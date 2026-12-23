from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Boolean, Text
from datetime import datetime
from database import Base

class TradeModel(Base):
    __tablename__ = 'trades'
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey('users.id'), index=True, nullable=True)
    pair = Column(String, index=True)
    direction = Column(String)
    entry_price = Column(Float)
    exit_price = Column(Float)
    pnl = Column(Float)
    date = Column(DateTime, default=datetime.utcnow)
    strategy = Column(String)


class BalanceSnapshot(Base):
    __tablename__ = 'balance_snapshots'
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey('users.id'), index=True, nullable=True)
    exchange = Column(String, index=True, nullable=False)
    balance_usd = Column(Float, nullable=False)
    captured_at = Column(DateTime, default=datetime.utcnow, index=True, nullable=False)


class User(Base):
    __tablename__ = 'users'
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(320), unique=True, index=True, nullable=False)
    password_hash = Column(String(256), nullable=False)
    plan = Column(String(16), nullable=False, default='free')
    plan_expires_at = Column(DateTime, nullable=True)
    billing_status = Column(String(24), nullable=False, default='free')
    paypal_subscription_id = Column(String(128), unique=True, nullable=True)
    affiliate_code = Column(String(32), nullable=True)
    affiliate_partner = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class AuthSession(Base):
    __tablename__ = 'auth_sessions'
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), index=True, nullable=False)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime, nullable=False, index=True)


class AppNotification(Base):
    __tablename__ = 'app_notifications'
    id = Column(String(96), primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), index=True, nullable=False)
    title = Column(String(240), nullable=False)
    detail = Column(Text, nullable=False, default='')
    type = Column(String(24), nullable=False, default='info')
    is_read = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)


class PriceAlert(Base):
    __tablename__ = 'price_alerts'
    id = Column(String(96), primary_key=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='CASCADE'), index=True, nullable=False)
    symbol = Column(String(24), nullable=False)
    direction = Column(String(8), nullable=False)
    next_price = Column(Float, nullable=False)
    step = Column(Float, nullable=False)
    exchange = Column(String(24), nullable=False, default='bybit')
    last_price = Column(Float, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, index=True)
