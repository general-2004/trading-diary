# Local coin icon catalogue

- `catalogue/` contains 2,064 SVG token icons from `@web3icons/core` 4.0.58 (MIT); full-canvas background shapes are removed for clean circular rendering.
- Logos render locally in monochrome. If a ticker has no local logo, the UI shows a centered ticker initial instead of a remote image with an unwanted background.
- `monochrome/fartcoin.png` is a transparent white mark derived from the high-resolution CoinGecko FARTCOIN image, used because FARTCOIN is absent from the SVG catalogue.
- `monochrome/brett.png` is the transparent white foreground of the bundled BRETT icon, with the blue tile removed.
- `monochrome/init.png` is a transparent white mark derived from the official Initia registry logo.

The trade history icon component loads local files only. Ticker aliases and numeric contract prefixes are normalized before lookup.

- Original Initia logo: [Initia registry](https://github.com/initia-labs/initia-registry).
