from fastapi.middleware.cors import CORSMiddleware
from fastapi import FastAPI, Depends, UploadFile, File, HTTPException, Query, Request, Response, Cookie
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from sqlalchemy import and_, func, text
from database import engine, get_db, Base, SessionLocal
from models import TradeModel, BalanceSnapshot, User, AuthSession, AppNotification, PriceAlert
import asyncio
import csv
import io
import logging
import os
import hashlib
import hmac
import secrets
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from pydantic import BaseModel, Field
import httpx
from typing import List, Optional


# Создаем таблицы в базе данных (если они еще не созданы)
Base.metadata.create_all(bind=engine)

# Add ownership columns to installations created before account support.
# Existing rows remain unowned and are never exposed to a newly registered account.
with engine.begin() as connection:
    for table in ("trades", "balance_snapshots"):
        columns = {row[1] for row in connection.execute(text(f"PRAGMA table_info({table})"))} if engine.dialect.name == "sqlite" else {
            row[0] for row in connection.execute(text(
                "SELECT column_name FROM information_schema.columns WHERE table_name = :table"
            ), {"table": table})
        }
        if "user_id" not in columns:
            connection.execute(text(f"ALTER TABLE {table} ADD COLUMN user_id INTEGER"))
    user_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(users)"))} if engine.dialect.name == "sqlite" else {
        row[0] for row in connection.execute(text(
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'users'"
        ))
    }
    if "affiliate_code" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN affiliate_code VARCHAR(32)"))
    if "affiliate_partner" not in user_columns:
        connection.execute(text("ALTER TABLE users ADD COLUMN affiliate_partner VARCHAR(64)"))

app = FastAPI()
logger = logging.getLogger(__name__)

SESSION_COOKIE = "trading_diary_session"
SESSION_DAYS = 30
MAX_PRICE_ALERTS_PER_USER = 6
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "true" if os.getenv("RENDER") else "false").lower() == "true"

class Credentials(BaseModel):
    email: str
    password: str

class CheckoutRequest(BaseModel):
    plan: str
    promo_code: Optional[str] = Field(default=None, max_length=32)

class PromoCodeRequest(BaseModel):
    code: str = Field(min_length=1, max_length=32)

class NotificationPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    title: str = Field(min_length=1, max_length=240)
    detail: str = Field(default='', max_length=4000)
    type: str = Field(default='info', max_length=24)
    read: bool = False
    created_at: Optional[datetime] = None

class PriceAlertPayload(BaseModel):
    id: str = Field(min_length=1, max_length=96)
    symbol: str = Field(min_length=1, max_length=24)
    direction: str
    next_price: float = Field(gt=0)
    step: float = Field(gt=0)
    exchange: str = Field(default='bybit', max_length=24)
    last_price: Optional[float] = None

class PriceAlertProgressPayload(BaseModel):
    next_price: float = Field(gt=0)
    last_price: Optional[float] = None

class TradeStrategyPayload(BaseModel):
    strategy: str = Field(default='', max_length=120)

def _password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310_000)
    return f"{salt.hex()}${digest.hex()}"

def _password_matches(password: str, saved_hash: str) -> bool:
    try:
        salt_hex, digest_hex = saved_hash.split("$", 1)
        return hmac.compare_digest(_password_hash(password, bytes.fromhex(salt_hex)).split("$", 1)[1], digest_hex)
    except (ValueError, TypeError):
        return False

def _user_payload(user: User) -> dict:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    active = user.plan in ("monthly", "yearly") and (user.plan_expires_at is None or user.plan_expires_at > now)
    return {
        "id": user.id,
        "email": user.email,
        "plan": user.plan if active or user.plan == "free" else "expired",
        "plan_expires_at": user.plan_expires_at.replace(tzinfo=timezone.utc).isoformat() if user.plan_expires_at else None,
        "is_pro": active,
        "billing_status": user.billing_status,
    }

def _new_session(response: Response, db: Session, user: User):
    raw_token = secrets.token_urlsafe(48)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    expires_at = now + timedelta(days=SESSION_DAYS)
    db.query(AuthSession).filter(AuthSession.expires_at <= now).delete(synchronize_session=False)
    db.add(AuthSession(user_id=user.id, token_hash=hashlib.sha256(raw_token.encode()).hexdigest(), expires_at=expires_at))
    db.commit()
    response.set_cookie(
        SESSION_COOKIE, raw_token, max_age=SESSION_DAYS * 86400, httponly=True,
        secure=COOKIE_SECURE, samesite="lax", path="/",
    )

def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    session_cookie: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE),
) -> User:
    if not session_cookie:
        raise HTTPException(status_code=401, detail="Authentication required")
    token_hash = hashlib.sha256(session_cookie.encode()).hexdigest()
    session = db.query(AuthSession).filter(
        AuthSession.token_hash == token_hash,
        AuthSession.expires_at > datetime.now(timezone.utc).replace(tzinfo=None),
    ).first()
    user = db.query(User).filter(User.id == session.user_id).first() if session else None
    if not user:
        raise HTTPException(status_code=401, detail="Session expired")
    request.state.user = user
    return user

def get_pro_user(user: User = Depends(get_current_user)) -> User:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if user.plan not in ("monthly", "yearly") or (user.plan_expires_at and user.plan_expires_at <= now):
        raise HTTPException(status_code=403, detail="This feature requires an active Pro subscription")
    return user

@app.post("/api/auth/register")
def register(payload: Credentials, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if len(email) > 320 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    if len(payload.password) < 12:
        raise HTTPException(status_code=400, detail="Password must be at least 12 characters")
    if db.query(User.id).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user = User(email=email, password_hash=_password_hash(payload.password), plan="free", billing_status="free")
    db.add(user)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    db.refresh(user)
    _new_session(response, db, user)
    return _user_payload(user)

@app.post("/api/auth/login")
def login(payload: Credentials, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not _password_matches(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    _new_session(response, db, user)
    return _user_payload(user)

@app.get("/api/auth/me")
def auth_me(user: User = Depends(get_current_user)):
    return _user_payload(user)

@app.post("/api/auth/logout")
def logout(response: Response, session_cookie: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE), db: Session = Depends(get_db)):
    if session_cookie:
        token_hash = hashlib.sha256(session_cookie.encode()).hexdigest()
        db.query(AuthSession).filter(AuthSession.token_hash == token_hash).delete(synchronize_session=False)
        db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/", httponly=True, secure=COOKIE_SECURE, samesite="lax")
    return {"ok": True}

def _notification_payload(item: AppNotification) -> dict:
    return {
        "id": item.id,
        "title": item.title,
        "detail": item.detail,
        "type": item.type,
        "createdAt": item.created_at.replace(tzinfo=timezone.utc).isoformat(),
        "read": item.is_read,
    }

def _price_alert_payload(item: PriceAlert) -> dict:
    return {
        "id": item.id,
        "symbol": item.symbol,
        "direction": item.direction,
        "nextPrice": item.next_price,
        "step": item.step,
        "exchange": item.exchange,
        "lastPrice": item.last_price,
    }

@app.get("/api/notifications")
def get_notifications(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    items = db.query(AppNotification).filter(AppNotification.user_id == user.id).order_by(AppNotification.created_at.desc()).limit(60).all()
    return [_notification_payload(item) for item in items]

@app.post("/api/notifications")
def create_notification(payload: NotificationPayload, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    existing = db.query(AppNotification).filter(AppNotification.id == payload.id).first()
    if existing:
        if existing.user_id != user.id:
            raise HTTPException(status_code=409, detail="Notification ID already exists")
        return _notification_payload(existing)
    created_at = payload.created_at or datetime.now(timezone.utc)
    if created_at.tzinfo is not None:
        created_at = created_at.astimezone(timezone.utc).replace(tzinfo=None)
    item = AppNotification(
        id=payload.id, user_id=user.id, title=payload.title.strip(), detail=payload.detail,
        type=payload.type, is_read=payload.read, created_at=created_at,
    )
    db.add(item)
    db.commit()
    excess = db.query(AppNotification).filter(AppNotification.user_id == user.id).order_by(AppNotification.created_at.desc()).offset(60).all()
    if excess:
        for old_item in excess:
            db.delete(old_item)
        db.commit()
    return _notification_payload(item)

@app.patch("/api/notifications/read")
def mark_notifications_read(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.query(AppNotification).filter(AppNotification.user_id == user.id, AppNotification.is_read.is_(False)).update({AppNotification.is_read: True}, synchronize_session=False)
    db.commit()
    return {"ok": True}

@app.delete("/api/notifications")
def clear_notifications(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.query(AppNotification).filter(AppNotification.user_id == user.id).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}

@app.delete("/api/notifications/{notification_id}")
def delete_notification(notification_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.query(AppNotification).filter(AppNotification.id == notification_id, AppNotification.user_id == user.id).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}

@app.get("/api/price-alerts")
def get_price_alerts(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    items = db.query(PriceAlert).filter(PriceAlert.user_id == user.id).order_by(PriceAlert.created_at.asc()).all()
    return [_price_alert_payload(item) for item in items]

@app.post("/api/price-alerts")
def create_price_alert(payload: PriceAlertPayload, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if payload.direction not in ("above", "below"):
        raise HTTPException(status_code=400, detail="Direction must be above or below")
    base_symbol = re.sub(r"[^A-Z0-9]", "", payload.symbol.upper())
    base_symbol = re.sub(r"(USDT|USD)$", "", base_symbol)
    symbol = f"{base_symbol}USDT"
    exchange = payload.exchange.strip().lower()
    # Serialize alert creation per account so parallel requests cannot exceed the cap.
    db.query(User).filter(User.id == user.id).with_for_update().first()
    existing = db.query(PriceAlert).filter(PriceAlert.id == payload.id).first()
    if existing:
        if existing.user_id != user.id:
            raise HTTPException(status_code=409, detail="Price alert ID already exists")
        return _price_alert_payload(existing)
    price_tolerance = max(abs(payload.next_price) * 1e-9, 1e-10)
    step_tolerance = max(abs(payload.step) * 1e-9, 1e-10)
    duplicates = db.query(PriceAlert).filter(
        PriceAlert.user_id == user.id,
        PriceAlert.symbol == symbol,
        PriceAlert.direction == payload.direction,
        PriceAlert.exchange == exchange,
        func.abs(PriceAlert.next_price - payload.next_price) < price_tolerance,
        func.abs(PriceAlert.step - payload.step) < step_tolerance,
    ).order_by(PriceAlert.created_at.asc()).all()
    if duplicates:
        canonical_alert = duplicates[0]
        for redundant_alert in duplicates[1:]:
            db.delete(redundant_alert)
        if len(duplicates) > 1:
            db.commit()
        return _price_alert_payload(canonical_alert)
    alert_count = db.query(PriceAlert).filter(PriceAlert.user_id == user.id).count()
    if alert_count >= MAX_PRICE_ALERTS_PER_USER:
        raise HTTPException(status_code=409, detail=f"You can have at most {MAX_PRICE_ALERTS_PER_USER} price alerts")
    alert = PriceAlert(
        id=payload.id, user_id=user.id, symbol=symbol, direction=payload.direction,
        next_price=payload.next_price, step=payload.step, exchange=exchange, last_price=payload.last_price,
    )
    db.add(alert)
    db.commit()
    return _price_alert_payload(alert)

@app.patch("/api/price-alerts/{alert_id}")
def update_price_alert_progress(alert_id: str, payload: PriceAlertProgressPayload, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    alert = db.query(PriceAlert).filter(PriceAlert.id == alert_id, PriceAlert.user_id == user.id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Price alert not found")
    alert.next_price = payload.next_price
    alert.last_price = payload.last_price
    db.commit()
    return _price_alert_payload(alert)

@app.delete("/api/price-alerts/{alert_id}")
def delete_price_alert(alert_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.query(PriceAlert).filter(PriceAlert.id == alert_id, PriceAlert.user_id == user.id).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}

def _paypal_config():
    mode = os.getenv("PAYPAL_MODE", "sandbox").lower()
    base = "https://api-m.paypal.com" if mode == "live" else "https://api-m.sandbox.paypal.com"
    client_id, secret = os.getenv("PAYPAL_CLIENT_ID"), os.getenv("PAYPAL_CLIENT_SECRET")
    if not client_id or not secret:
        raise HTTPException(status_code=503, detail="PayPal billing is not configured")
    return base, client_id, secret

DEFAULT_PAYPAL_PLAN_IDS = {
    "monthly": "P-90G1281620362921DNMLQAWY",
    "yearly": "P-06C56625FG224445DNMLQDHA",
}
PROMO_PAYPAL_PLAN_ID = os.getenv("PAYPAL_PROMO_PLAN_ID", "P-9PA67930SU892381BNMV2G4A")
PROMO_PAYPAL_YEARLY_PLAN_ID = os.getenv("PAYPAL_PROMO_YEARLY_PLAN_ID")
PROMO_CODES = {
    "PARTNER1": {"affiliate": "partner1", "discountLabel": "20% off", "paypalPlanIds": {"monthly": PROMO_PAYPAL_PLAN_ID, "yearly": PROMO_PAYPAL_YEARLY_PLAN_ID}},
    "PARTNER2": {"affiliate": "partner2", "discountLabel": "20% off", "paypalPlanIds": {"monthly": PROMO_PAYPAL_PLAN_ID, "yearly": PROMO_PAYPAL_YEARLY_PLAN_ID}},
}

def _promo_details(code: str | None) -> dict | None:
    normalized = str(code or "").strip().upper()
    return PROMO_CODES.get(normalized) if normalized else None

def _paypal_plan_id(plan: str) -> str:
    env_key = "PAYPAL_MONTHLY_PLAN_ID" if plan == "monthly" else "PAYPAL_YEARLY_PLAN_ID"
    return os.getenv(env_key) or DEFAULT_PAYPAL_PLAN_IDS[plan]

def _paypal_custom_id(user_id: int, plan: str, code: str | None = None, affiliate: str | None = None) -> str:
    values = [f"uid={user_id}", f"plan={plan}"]
    if code and affiliate:
        values.extend((f"code={code}", f"affiliate={affiliate}"))
    return "|".join(values)

def _parse_paypal_custom_id(value: str | None) -> dict:
    parsed = {}
    for item in str(value or "").split("|"):
        key, separator, content = item.partition("=")
        if separator:
            parsed[key] = content
    return parsed

def _paypal_plan_name(plan_id: str | None) -> str | None:
    if plan_id and plan_id == _paypal_plan_id("monthly"):
        return "monthly"
    if plan_id and plan_id == _paypal_plan_id("yearly"):
        return "yearly"
    return None

def _paypal_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
    except (TypeError, ValueError):
        return None

def _subscription_expiry(billing_info: dict, plan: str) -> datetime:
    next_billing = _paypal_datetime(billing_info.get("next_billing_time"))
    if next_billing:
        return next_billing
    return datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=365 if plan == "yearly" else 30)

async def _paypal_access_token(client: httpx.AsyncClient, base: str, client_id: str, secret: str) -> str:
    response = await client.post(f"{base}/v1/oauth2/token", data={"grant_type": "client_credentials"}, auth=(client_id, secret))
    if response.is_error:
        raise HTTPException(status_code=502, detail="Could not authenticate with PayPal")
    return response.json()["access_token"]

@app.post("/api/billing/promo/validate")
def validate_billing_promo(payload: PromoCodeRequest, user: User = Depends(get_current_user)):
    code = payload.code.strip().upper()
    promo = _promo_details(code)
    if not promo:
        raise HTTPException(status_code=400, detail="Promo code is invalid")
    return {"valid": True, "code": code, "discount_label": promo["discountLabel"]}

@app.post("/api/billing/checkout")
async def create_checkout(payload: CheckoutRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.plan not in ("monthly", "yearly"):
        raise HTTPException(status_code=400, detail="Choose a valid Pro plan")
    promo_code = str(payload.promo_code or "").strip().upper() or None
    promo = _promo_details(promo_code)
    if promo_code and not promo:
        raise HTTPException(status_code=400, detail="Promo code is invalid")
    plan_id = promo["paypalPlanIds"].get(payload.plan) if promo else _paypal_plan_id(payload.plan)
    if promo and not plan_id:
        raise HTTPException(status_code=503, detail="Set PAYPAL_PROMO_YEARLY_PLAN_ID to the active yearly promo plan in PayPal")
    base, client_id, secret = _paypal_config()
    if user.billing_status in ("pending", "active") and user.paypal_subscription_id:
        # A checkout can be abandoned after PayPal creates its subscription but
        # before the user approves it. Resume that approval instead of leaving
        # the account permanently blocked by a stale local `pending` flag.
        async with httpx.AsyncClient(timeout=20) as client:
            access_token = await _paypal_access_token(client, base, client_id, secret)
            existing_response = await client.get(
                f"{base}/v1/billing/subscriptions/{user.paypal_subscription_id}",
                headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            )
        if existing_response.status_code == 404:
            user.paypal_subscription_id = None
            user.billing_status = "free"
            user.plan = "free"
            user.plan_expires_at = None
            db.commit()
        elif existing_response.is_error:
            raise HTTPException(status_code=502, detail="Could not verify the existing PayPal subscription")
        else:
            existing = existing_response.json()
            existing_status = str(existing.get("status", "")).upper()
            existing_context = _parse_paypal_custom_id(existing.get("custom_id"))
            if existing_status == "ACTIVE":
                plan = existing_context.get("plan") or _paypal_plan_name(existing.get("plan_id"))
                if plan:
                    user.plan = plan
                    user.billing_status = "active"
                    user.plan_expires_at = _subscription_expiry(existing.get("billing_info") or {}, plan)
                    if existing_context.get("code") in PROMO_CODES:
                        user.affiliate_code = existing_context["code"]
                        user.affiliate_partner = PROMO_CODES[existing_context["code"]]["affiliate"]
                    db.commit()
                raise HTTPException(status_code=409, detail="A PayPal subscription is already active")
            if existing_status in ("CREATED", "APPROVAL_PENDING", "APPROVED"):
                existing_plan = existing_context.get("plan") or _paypal_plan_name(existing.get("plan_id"))
                same_checkout = (
                    existing_plan == payload.plan
                    and existing_context.get("code") == promo_code
                    and existing.get("plan_id") == plan_id
                )
                if same_checkout:
                    approval = next((link["href"] for link in existing.get("links", []) if link.get("rel") == "approve"), None)
                    if approval:
                        return {"approval_url": approval}
                    raise HTTPException(status_code=502, detail="PayPal did not return an approval link for the existing subscription")
                # PayPal cannot cancel a subscription that is still awaiting
                # buyer approval. Detach that unapproved attempt locally so a
                # changed plan or promo code can start a fresh checkout.
                user.paypal_subscription_id = None
                user.billing_status = "free"
                user.plan = "free"
                user.plan_expires_at = None
                db.commit()
            elif existing_status in ("CANCELLED", "EXPIRED"):
                user.paypal_subscription_id = None
                user.billing_status = "free"
                user.plan = "free"
                user.plan_expires_at = None
                db.commit()
            else:
                raise HTTPException(status_code=409, detail=f"The existing PayPal subscription has status {existing_status or 'unknown'}")
    app_url = os.getenv("APP_BASE_URL", "").rstrip("/")
    if not app_url:
        raise HTTPException(status_code=503, detail="Set APP_BASE_URL before accepting subscriptions")
    async with httpx.AsyncClient(timeout=20) as client:
        access_token = await _paypal_access_token(client, base, client_id, secret)
        response = await client.post(
            f"{base}/v1/billing/subscriptions",
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json", "Prefer": "return=representation"},
            json={
                "plan_id": plan_id,
                "custom_id": _paypal_custom_id(user.id, payload.plan, promo_code, promo["affiliate"] if promo else None),
                "application_context": {
                    "brand_name": "TradeLog",
                    "user_action": "SUBSCRIBE_NOW",
                    "return_url": f"{app_url}/?billing=success",
                    "cancel_url": f"{app_url}/?billing=cancelled",
                },
            },
        )
        if response.is_error:
            try:
                paypal_error = response.json()
            except ValueError:
                paypal_error = {"message": response.text[:500]}
            logger.warning("PayPal subscription create rejected (%s): %s", response.status_code, paypal_error)
            reasons = [
                str(item.get("description") or item.get("issue"))
                for item in paypal_error.get("details", [])
                if isinstance(item, dict) and (item.get("description") or item.get("issue"))
            ] if isinstance(paypal_error, dict) else []
            paypal_message = paypal_error.get("message", "") if isinstance(paypal_error, dict) else ""
            detail = "; ".join(part for part in [paypal_message, *reasons] if part)
            raise HTTPException(status_code=502, detail=f"PayPal could not create the subscription: {detail or 'check the PayPal plan and account mode'}")
    result = response.json()
    user.paypal_subscription_id = result.get("id")
    user.billing_status = "pending"
    user.plan = "free"
    db.commit()
    approval = next((link["href"] for link in result.get("links", []) if link.get("rel") == "approve"), None)
    if not approval:
        raise HTTPException(status_code=502, detail="PayPal did not return an approval link")
    return {"approval_url": approval, "discount_label": promo["discountLabel"] if promo else None}

@app.post("/api/billing/cancel")
async def cancel_subscription(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not user.paypal_subscription_id or user.billing_status not in ("active", "pending"):
        raise HTTPException(status_code=409, detail="There is no active PayPal subscription to cancel")
    base, client_id, secret = _paypal_config()
    async with httpx.AsyncClient(timeout=20) as client:
        access_token = await _paypal_access_token(client, base, client_id, secret)
        result = await client.post(
            f"{base}/v1/billing/subscriptions/{user.paypal_subscription_id}/cancel",
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            json={"reason": "Cancelled by subscriber"},
        )
        if result.is_error:
            raise HTTPException(status_code=502, detail="PayPal could not cancel the subscription")
    user.billing_status = "cancelled"
    db.commit()
    return _user_payload(user)

@app.post("/api/billing/paypal-webhook")
async def paypal_webhook(request: Request, db: Session = Depends(get_db)):
    webhook_id = os.getenv("PAYPAL_WEBHOOK_ID")
    if not webhook_id:
        raise HTTPException(status_code=503, detail="PayPal webhook is not configured")
    event = await request.json()
    headers = request.headers
    verification = {
        "auth_algo": headers.get("paypal-auth-algo"),
        "cert_url": headers.get("paypal-cert-url"),
        "transmission_id": headers.get("paypal-transmission-id"),
        "transmission_sig": headers.get("paypal-transmission-sig"),
        "transmission_time": headers.get("paypal-transmission-time"),
        "webhook_id": webhook_id,
        "webhook_event": event,
    }
    if not all(verification[key] for key in ("auth_algo", "cert_url", "transmission_id", "transmission_sig", "transmission_time")):
        raise HTTPException(status_code=400, detail="Missing PayPal signature headers")
    base, client_id, secret = _paypal_config()
    async with httpx.AsyncClient(timeout=20) as client:
        access_token = await _paypal_access_token(client, base, client_id, secret)
        checked = await client.post(
            f"{base}/v1/notifications/verify-webhook-signature",
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}, json=verification,
        )
        if checked.is_error or checked.json().get("verification_status") != "SUCCESS":
            raise HTTPException(status_code=400, detail="Invalid PayPal webhook signature")
    event_type = str(event.get("event_type", ""))
    resource = event.get("resource") or {}
    subscription_id = resource.get("id") or resource.get("billing_agreement_id")
    user = db.query(User).filter(User.paypal_subscription_id == subscription_id).first() if subscription_id else None
    if user:
        custom = _parse_paypal_custom_id(resource.get("custom_id"))
        if event_type == "BILLING.SUBSCRIPTION.ACTIVATED":
            user.plan = custom.get("plan") or _paypal_plan_name(resource.get("plan_id")) or "free"
            user.billing_status = "active" if user.plan != "free" else "pending"
            if user.plan != "free":
                user.plan_expires_at = _subscription_expiry(resource.get("billing_info") or {}, user.plan)
            promo = _promo_details(custom.get("code"))
            if promo and custom.get("affiliate") == promo["affiliate"]:
                user.affiliate_code = custom["code"]
                user.affiliate_partner = promo["affiliate"]
        elif event_type == "PAYMENT.SALE.COMPLETED":
            # A successful renewal must extend access too. Read the absolute
            # next billing date from PayPal so duplicate webhooks are harmless.
            async with httpx.AsyncClient(timeout=20) as client:
                access_token = await _paypal_access_token(client, base, client_id, secret)
                current = await client.get(
                    f"{base}/v1/billing/subscriptions/{subscription_id}",
                    headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                )
            if current.is_error:
                raise HTTPException(status_code=502, detail="Could not refresh PayPal subscription after payment")
            subscription = current.json()
            custom = _parse_paypal_custom_id(subscription.get("custom_id"))
            plan = custom.get("plan") or _paypal_plan_name(subscription.get("plan_id"))
            if plan and subscription.get("status") == "ACTIVE":
                user.plan = plan
                user.billing_status = "active"
                user.plan_expires_at = _subscription_expiry(subscription.get("billing_info") or {}, plan)
                promo = _promo_details(custom.get("code"))
                if promo and custom.get("affiliate") == promo["affiliate"]:
                    user.affiliate_code = custom["code"]
                    user.affiliate_partner = promo["affiliate"]
        elif event_type in ("BILLING.SUBSCRIPTION.EXPIRED", "BILLING.SUBSCRIPTION.SUSPENDED"):
            user.plan = "free"
            user.billing_status = "expired" if event_type.endswith("EXPIRED") else "suspended"
            user.plan_expires_at = None
        elif event_type == "BILLING.SUBSCRIPTION.CANCELLED":
            user.billing_status = "cancelled"
        db.commit()
    return {"ok": True}

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv(
        "ALLOWED_ORIGINS", "http://127.0.0.1:5500,http://localhost:5500"
    ).split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from exchange_sync import CurrentPosition, NormalizedTrade, SyncRequest, fetch_exchange_equity, fetch_open_positions, fetch_public_mark_prices, sync_trades_from_exchange

# Keep API credentials in memory only. Once the user connects and saves a
# snapshot, the running backend can sample account equity periodically without
# writing exchange secrets to disk.
BALANCE_SAMPLE_INTERVAL_SECONDS = 5 * 60
POSITION_SAMPLE_INTERVAL_SECONDS = 20
BALANCE_WATCHES = {}
POSITION_WATCHES = {}
POSITION_SNAPSHOTS = {}
_balance_sampler_task = None
_position_sampler_task = None

def _save_balance_snapshot(db: Session, user_id: int, exchange: str, balance_usd: float):
    captured_at = datetime.now(timezone.utc)
    snapshot = BalanceSnapshot(
        user_id=user_id,
        exchange=exchange,
        balance_usd=balance_usd,
        captured_at=captured_at.replace(tzinfo=None),
    )
    db.add(snapshot)
    db.commit()
    db.refresh(snapshot)
    return snapshot

async def _sample_connected_balances():
    while True:
        await asyncio.sleep(BALANCE_SAMPLE_INTERVAL_SECONDS)
        for owner_key, payload in list(BALANCE_WATCHES.items()):
            db = SessionLocal()
            try:
                user_id, exchange = owner_key
                user = db.query(User).filter(User.id == user_id).first()
                now = datetime.now(timezone.utc).replace(tzinfo=None)
                if not user or user.plan not in ("monthly", "yearly") or (user.plan_expires_at and user.plan_expires_at <= now):
                    BALANCE_WATCHES.pop(owner_key, None)
                    continue
                balance_usd = await fetch_exchange_equity(payload)
                _save_balance_snapshot(db, user_id, exchange, balance_usd)
            except Exception as exc:
                print(f"Periodic account-balance sample failed: {exc}")
            finally:
                db.close()

async def _sample_connected_positions():
    while True:
        await asyncio.sleep(POSITION_SAMPLE_INTERVAL_SECONDS)
        for owner_key, payload in list(POSITION_WATCHES.items()):
            try:
                positions = await fetch_open_positions(payload)
                POSITION_SNAPSHOTS[owner_key] = [position.dict() for position in positions]
            except Exception as exc:
                print(f"Periodic open-position sample failed: {exc}")

@app.on_event("startup")
async def start_balance_sampler():
    global _balance_sampler_task, _position_sampler_task
    if _balance_sampler_task is None or _balance_sampler_task.done():
        _balance_sampler_task = asyncio.create_task(_sample_connected_balances())
    if _position_sampler_task is None or _position_sampler_task.done():
        _position_sampler_task = asyncio.create_task(_sample_connected_positions())

@app.on_event("shutdown")
async def stop_balance_sampler():
    global _balance_sampler_task, _position_sampler_task
    for task in (_balance_sampler_task, _position_sampler_task):
        if task is None:
            continue
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    _balance_sampler_task = None
    _position_sampler_task = None

@app.post("/api/exchanges/sync", response_model=List[NormalizedTrade])
async def sync_exchange(payload: SyncRequest, user: User = Depends(get_pro_user)):
    try:
        return await sync_trades_from_exchange(payload)
    except HTTPException:
        raise
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=502, detail="The exchange took too long to respond. Try syncing again shortly.") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not reach the exchange. Try syncing again shortly.") from exc
    except Exception as exc:
        # Exchange responses occasionally change shape. Keep that failure as a
        # readable API error and retain the traceback in Render logs instead
        # of returning the generic HTML 500 page to the browser.
        logger.exception("Unexpected error while syncing %s trades", payload.exchange)
        raise HTTPException(
            status_code=502,
            detail="The exchange returned data TradeLog could not process. Try syncing again shortly.",
        ) from exc

@app.post("/api/exchanges/positions", response_model=List[CurrentPosition])
async def exchange_positions(payload: SyncRequest, user: User = Depends(get_current_user)):
    exchange = payload.exchange.lower().strip()
    try:
        positions = await fetch_open_positions(payload)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach {exchange} to refresh open positions. Try again shortly.") from exc
    owner_key = (user.id, exchange)
    POSITION_SNAPSHOTS[owner_key] = [position.dict() for position in positions]
    POSITION_WATCHES[owner_key] = payload
    return positions

@app.get("/api/exchanges/current-positions", response_model=List[CurrentPosition])
def get_current_positions(exchange: str = Query(...), user: User = Depends(get_current_user)):
    key = (user.id, exchange.lower().strip())
    if key not in POSITION_SNAPSHOTS:
        raise HTTPException(status_code=404, detail="No current-position snapshot is available")
    return POSITION_SNAPSHOTS[key]

@app.post("/api/exchanges/balance-snapshot")
async def exchange_balance_snapshot(payload: SyncRequest, db: Session = Depends(get_db), user: User = Depends(get_pro_user)):
    balance_usd = await fetch_exchange_equity(payload)
    exchange = payload.exchange.lower().strip()
    BALANCE_WATCHES[(user.id, exchange)] = SyncRequest(
        exchange=exchange,
        connection_name=payload.connection_name,
        api_key=payload.api_key,
        api_secret=payload.api_secret,
        days=payload.days,
    )
    # Keep a first sample immediately so the balance chart has data without
    # waiting for the periodic sampler's first interval.
    snapshot = _save_balance_snapshot(db, user.id, exchange, balance_usd)
    return {
        "id": snapshot.id,
        "exchange": snapshot.exchange,
        "balance_usd": snapshot.balance_usd,
        "captured_at": snapshot.captured_at.replace(tzinfo=timezone.utc).isoformat(),
    }

@app.get("/api/exchanges/balance-history")
def exchange_balance_history(
    exchange: Optional[str] = None,
    limit: int = Query(100000, ge=1, le=100000),
    granularity: str = "daily",
    start: Optional[str] = None,
    end: Optional[str] = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_pro_user),
):
    query = db.query(BalanceSnapshot).filter(BalanceSnapshot.user_id == user.id)
    if exchange:
        query = query.filter(BalanceSnapshot.exchange == exchange.lower().strip())

    if granularity == "intraday":
        # A selected calendar day needs the original samples to show the
        # balance movement throughout that day.
        try:
            if start and end:
                start_utc = datetime.fromisoformat(start).replace(tzinfo=None)
                end_utc = datetime.fromisoformat(end).replace(tzinfo=None)
                query = query.filter(
                    BalanceSnapshot.captured_at >= start_utc,
                    BalanceSnapshot.captured_at < end_utc,
                )
            snapshots = query.order_by(BalanceSnapshot.captured_at.desc()).limit(min(limit, 5000)).all()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid balance-history date range")
    else:
        # The chart displays daily closing equity outside a single-day view.
        # Return one snapshot per exchange per day instead of transferring the
        # full five-minute sampling history on every analytics page visit.
        daily_query = db.query(
            BalanceSnapshot.exchange.label("exchange"),
            func.max(BalanceSnapshot.captured_at).label("captured_at"),
        ).filter(BalanceSnapshot.user_id == user.id)
        if exchange:
            daily_query = daily_query.filter(BalanceSnapshot.exchange == exchange.lower().strip())
        daily_points = daily_query.group_by(
            BalanceSnapshot.exchange,
            func.date(BalanceSnapshot.captured_at),
        ).subquery()
        snapshots = db.query(BalanceSnapshot).join(
            daily_points,
            and_(
                BalanceSnapshot.exchange == daily_points.c.exchange,
                BalanceSnapshot.captured_at == daily_points.c.captured_at,
            BalanceSnapshot.user_id == user.id,
            ),
        ).order_by(BalanceSnapshot.captured_at.desc()).limit(min(limit, 10000)).all()
    snapshots.reverse()
    return [
        {
            "exchange": item.exchange,
            "balance_usd": item.balance_usd,
            "date": item.captured_at.replace(tzinfo=timezone.utc).isoformat(),
        }
        for item in snapshots
    ]

@app.get("/api/market/prices")
async def market_prices(exchange: str, symbols: str = Query(..., description="Comma-separated futures symbols")):
    requested_symbols = [symbol for symbol in symbols.split(",") if symbol.strip()]
    if len(requested_symbols) > 100:
        raise HTTPException(status_code=400, detail="A maximum of 100 symbols can be refreshed at once")
    prices = await fetch_public_mark_prices(exchange, requested_symbols)
    return {"exchange": exchange.lower().strip(), "prices": prices, "updated_at": datetime.now(timezone.utc).isoformat()}

def _calc_period_metrics(trades_list):
    total_trades = len(trades_list)
    if total_trades == 0:
        return {
            "total_pnl": 0.0,
            "profit_factor": 0.0,
            "total_trades": 0,
        }

    winning_trades = [t for t in trades_list if (t.pnl or 0) >= 0]
    losing_trades = [t for t in trades_list if (t.pnl or 0) < 0]

    total_pnl = sum(t.pnl or 0 for t in trades_list)
    gross_profit = sum(t.pnl for t in winning_trades if t.pnl)
    gross_loss = abs(sum(t.pnl for t in losing_trades if t.pnl))

    profit_factor = (
        round(gross_profit / gross_loss, 2)
        if gross_loss > 0
        else (round(gross_profit, 2) if gross_profit > 0 else 0.0)
    )

    return {
        "total_pnl": round(total_pnl, 2),
        "profit_factor": profit_factor,
        "total_trades": total_trades,
    }


def _pct_change(current_val, prev_val):
    if prev_val == 0:
        return 100.0 if current_val > 0 else (-100.0 if current_val < 0 else 0.0)
    return round(((current_val - prev_val) / abs(prev_val)) * 100, 1)


@app.get("/api/stats")
def get_dashboard_stats(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    trades = db.query(TradeModel).filter(TradeModel.user_id == user.id).all()

    total_trades = len(trades)
    if total_trades == 0:
        return {
            "total_pnl": 0.0,
            "win_rate": 0.0,
            "profit_factor": 0.0,
            "total_trades": 0,
            "pnl_change_pct": 0.0,
            "pf_change_pct": 0.0,
            "trades_change_pct": 0.0,
        }

    winning_trades = [t for t in trades if (t.pnl or 0) >= 0]
    losing_trades = [t for t in trades if (t.pnl or 0) < 0]

    total_pnl = sum(t.pnl or 0 for t in trades)
    win_rate = round((len(winning_trades) / total_trades) * 100, 1)

    gross_profit = sum(t.pnl for t in winning_trades if t.pnl)
    gross_loss = abs(sum(t.pnl for t in losing_trades if t.pnl))

    profit_factor = (
        round(gross_profit / gross_loss, 2)
        if gross_loss > 0
        else (round(gross_profit, 2) if gross_profit > 0 else 0.0)
    )

    now = datetime.utcnow()
    current_start = now - timedelta(days=30)
    prev_start = now - timedelta(days=60)

    current_period = [t for t in trades if t.date and t.date >= current_start]
    prev_period = [t for t in trades if t.date and prev_start <= t.date < current_start]

    cur_m = _calc_period_metrics(current_period)
    prev_m = _calc_period_metrics(prev_period)

    return {
        "total_pnl": round(total_pnl, 2),
        "win_rate": win_rate,
        "profit_factor": profit_factor,
        "total_trades": total_trades,
        "pnl_change_pct": _pct_change(cur_m["total_pnl"], prev_m["total_pnl"]),
        "pf_change_pct": _pct_change(cur_m["profit_factor"], prev_m["profit_factor"]),
        "trades_change_pct": _pct_change(cur_m["total_trades"], prev_m["total_trades"]),
    }

@app.get("/api/pnl-chart")
def get_chart_data(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    # Достаем все сделки из базы (предполагается, что модель называется Trade)
    trades = db.query(TradeModel).filter(TradeModel.user_id == user.id).order_by(TradeModel.date.asc()).all()
    
    if not trades:
        return {"labels": [], "values": []}

    # Группируем PnL по датам
    daily_pnl = defaultdict(float)
    for trade in trades:
        # Обрезаем дату до дня (например, "Jun 14"), если в базе полная дата с временем
        date_str = str(trade.date)[:10] if trade.date else "Unknown"
        daily_pnl[date_str] += float(trade.pnl or 0)

    # Считаем кумулятивный (накопительный) итог
    sorted_dates = sorted(daily_pnl.keys())
    cumulative_sum = 0.0
    
    labels = []
    values = []
    
    for date in sorted_dates:
        cumulative_sum += daily_pnl[date]
        labels.append(date)
        values.append(round(cumulative_sum, 2))

    return {
        "labels": labels,
        "values": values
    }

@app.get("/api/trades")
def get_trades(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    trades = db.query(TradeModel).filter(TradeModel.user_id == user.id).all()
    return trades

@app.patch("/api/trades/{trade_id}/strategy")
def update_trade_strategy(
    trade_id: int,
    payload: TradeStrategyPayload,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    trade = db.query(TradeModel).filter(
        TradeModel.id == trade_id,
        TradeModel.user_id == user.id,
    ).first()
    if not trade:
        raise HTTPException(status_code=404, detail="Trade not found")
    trade.strategy = payload.strategy.strip() or None
    db.commit()
    return {"id": trade.id, "strategy": trade.strategy or ''}

@app.post("/api/trades/import")
async def import_trades(file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        # 1. Проверяем, что файл передан и имеет расширение .csv
        if not file.filename or not file.filename.lower().endswith('.csv'):
            raise HTTPException(status_code=400, detail="Файл должен быть в формате CSV")
        
        # 2. Читаем содержимое
        content = await file.read()
        if not content:
            raise HTTPException(status_code=400, detail="Загруженный файл пуст")
            
        # 3. Декодируем с автоопределением кодировки
        decoded = None
        for enc in ('utf-8-sig', 'utf-8', 'cp1251', 'latin-1'):
            try:
                decoded = content.decode(enc)
                break
            except UnicodeDecodeError:
                continue
                
        if not decoded:
            raise HTTPException(status_code=400, detail="Не удалось определить кодировку файла")

        # Accept line-ending backslashes copied from chat/code examples as
        # separators; they are outside the quoted CSV fields.
        cleaned_lines = []
        for line in decoded.splitlines():
            trimmed = line.rstrip()
            if trimmed.endswith('\\') and trimmed.count('"') % 2 == 0:
                trimmed = trimmed[:-1]
            cleaned_lines.append(trimmed)
        decoded = '\n'.join(cleaned_lines)

        # Spreadsheet apps on comma-decimal locales export CSV with semicolon
        # separators, while English locale exports use commas. The header row
        # has no numeric values, so it gives us a reliable delimiter signal.
        header_line = next((line for line in decoded.splitlines() if line.strip()), '')
        delimiter = max((',', ';', '\t'), key=header_line.count)
        if header_line.count(delimiter) == 0:
            delimiter = ','
        reader = csv.DictReader(io.StringIO(decoded), delimiter=delimiter)
        normalize_header = lambda value: re.sub(r'[^a-z0-9]+', '_', str(value or '').strip().lower()).strip('_')

        def parse_trade_number(value):
            text = str(value or '').strip().replace('\u00a0', '').replace('\u202f', '').replace(' ', '')
            if not text:
                return 0.0
            # Accept decimal commas and common thousands separators from
            # localized spreadsheet exports (for example 1.234,56 or 1,234.56).
            if ',' in text and '.' in text:
                if text.rfind(',') > text.rfind('.'):
                    text = text.replace('.', '').replace(',', '.')
                else:
                    text = text.replace(',', '')
            elif ',' in text:
                text = text.replace(',', '.')
            return float(text)

        headers = {normalize_header(header) for header in (reader.fieldnames or [])}
        if not headers.intersection({"pair", "symbol", "market"}) or not headers.intersection({"pnl", "realized_pnl", "closed_pnl", "profit"}):
            raise HTTPException(status_code=400, detail="Неподдерживаемый формат CSV. Нужны столбцы Pair/Symbol и PnL/Profit.")

        imported_trades = []
        for row in reader:
            if not row or not any(str(value or "").strip() for value in row.values()):
                continue
            values = {normalize_header(key): value for key, value in row.items() if key is not None}
            trade_pair = values.get('pair') or values.get('symbol') or values.get('market')
            trade_direction = values.get('direction') or values.get('side')
            raw_pnl = values.get('pnl') or values.get('realized_pnl') or values.get('closed_pnl') or values.get('profit')
            if raw_pnl is None or not str(raw_pnl).strip():
                raise HTTPException(status_code=400, detail="В каждой заполненной строке CSV укажите PnL.")
            raw_trade_date = values.get('date') or values.get('closed_at') or values.get('timestamp')
            trade_date = None
            if raw_trade_date:
                date_text = str(raw_trade_date).strip()
                try:
                    try:
                        trade_date = datetime.fromisoformat(date_text.replace('Z', '+00:00'))
                    except ValueError:
                        trade_date = datetime.strptime(date_text, '%m-%d-%Y')
                    if trade_date.tzinfo is not None:
                        trade_date = trade_date.astimezone(timezone.utc).replace(tzinfo=None)
                except ValueError as error:
                    raise HTTPException(status_code=400, detail="Некорректная дата в CSV. Используйте YYYY-MM-DD, MM-DD-YYYY или ISO формат.") from error
            try:
                trade_entry = parse_trade_number(values.get('entry_price') or values.get('avg_entry_price') or values.get('avgentryprice') or 0)
                trade_exit = parse_trade_number(values.get('exit_price') or values.get('avg_exit_price') or values.get('avgexitprice') or 0)
                trade_pnl = parse_trade_number(raw_pnl)
            except (TypeError, ValueError) as error:
                raise HTTPException(status_code=400, detail="В CSV найдены некорректные числовые значения цены или PnL.") from error
            if not trade_pair:
                raise HTTPException(status_code=400, detail="В одной из строк CSV отсутствует торговая пара.")
            trade_pair = str(trade_pair).strip().upper()
            trade_direction = str(trade_direction).strip().upper() if trade_direction else None
            trade_strategy = values.get('strategy')
            imported_trades.append(TradeModel(
                user_id=user.id,
                pair=trade_pair,
                direction=trade_direction,
                entry_price=trade_entry,
                exit_price=trade_exit,
                pnl=trade_pnl,
                strategy=trade_strategy,
                **({"date": trade_date} if trade_date else {}),
            ))

        if not imported_trades:
            raise HTTPException(status_code=400, detail="В CSV не найдено ни одной строки со сделкой.")

        # Replace only the CSV/manual dataset after validation. API imports
        # remain stored separately in the browser's API trade collection.
        db.query(TradeModel).filter(TradeModel.user_id == user.id).delete(synchronize_session=False)
        db.add_all(imported_trades)
        db.commit()
        imported_count = len(imported_trades)
            
        return {"message": f"Успешно импортировано сделок: {imported_count}"}
        
    except HTTPException as he:
        raise he
    except Exception as e:
        db.rollback()
        print(f"Критическая ошибка при импорте: {str(e)}")
        raise HTTPException(status_code=400, detail=f"Ошибка обработки: {str(e)}")

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

@app.get("/", include_in_schema=False)
def frontend_home():
    return RedirectResponse(url="/about.html")

app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
