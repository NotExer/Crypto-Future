import time
import requests

COINGECKO_BASE = "https://api.coingecko.com/api/v3"
BINANCE_PUBLIC_BASE = "https://data-api.binance.vision/api/v3"

_last_request_time = 0
_cache = {}
_fast_cache = {}

BINANCE_SYMBOLS = {
    "bitcoin": "BTC",
    "ethereum": "ETH",
    "binancecoin": "BNB",
    "solana": "SOL",
    "ripple": "XRP",
    "cardano": "ADA",
    "dogecoin": "DOGE",
    "tron": "TRX",
    "chainlink": "LINK",
    "avalanche-2": "AVAX",
    "polkadot": "DOT",
    "polygon": "MATIC",
    "litecoin": "LTC",
    "shiba-inu": "SHIB",
    "uniswap": "UNI",
    "near": "NEAR",
}

BINANCE_INTERVALS = {
    1: ("15m", 96),
    7: ("1h", 168),
    30: ("4h", 180),
    365: ("1d", 365),
}


def _get_json(url, params=None, ttl=15, timeout=15):
    """Hace request a CoinGecko con caché en memoria, rate-limit y reintento."""
    global _last_request_time
    
    # Generar clave de caché única basada en la URL y parámetros ordenados
    param_str = ""
    if params:
        sorted_params = sorted((str(k), str(v)) for k, v in params.items())
        param_str = "_" + "_".join(f"{k}={v}" for k, v in sorted_params)
    cache_key = f"{url}{param_str}"

    now = time.time()
    if cache_key in _cache:
        val, expiry = _cache[cache_key]
        if now < expiry:
            return val

    # Si es miss, respetamos el rate-limit de 1.5s
    elapsed = now - _last_request_time
    if elapsed < 1.5:
        time.sleep(1.5 - elapsed)
    _last_request_time = time.time()

    resp = requests.get(url, params=params, timeout=timeout)
    if resp.status_code == 429:
        retry_after = int(resp.headers.get("Retry-After", 30))
        print(f"[PRICE_CHECKER] Rate limited, esperando {retry_after}s...")
        time.sleep(retry_after)
        _last_request_time = time.time()
        resp = requests.get(url, params=params, timeout=timeout)
    resp.raise_for_status()
    
    data = resp.json()
    _cache[cache_key] = (data, time.time() + ttl)
    return data


def _get_json_fast(url, params=None, ttl=5, timeout=8):
    """Request ligero sin el sleep artificial del helper de CoinGecko."""
    param_str = ""
    if params:
        sorted_params = sorted((str(k), str(v)) for k, v in params.items())
        param_str = "_" + "_".join(f"{k}={v}" for k, v in sorted_params)
    cache_key = f"{url}{param_str}"

    now = time.time()
    if cache_key in _fast_cache:
        val, expiry = _fast_cache[cache_key]
        if now < expiry:
            return val

    resp = requests.get(url, params=params, timeout=timeout)
    resp.raise_for_status()
    data = resp.json()
    _fast_cache[cache_key] = (data, time.time() + ttl)
    return data


def binance_symbol_for_coin(crypto_id: str, symbol: str | None = None) -> str | None:
    base = (symbol or BINANCE_SYMBOLS.get(crypto_id) or "").upper()
    return f"{base}USDT" if base else None


def get_fast_price(crypto_id: str, currency: str = "usd", symbol: str | None = None):
    """Precio rápido desde Binance para pares USDT; retorna None si no aplica."""
    if currency.lower() != "usd":
        return None

    binance_symbol = binance_symbol_for_coin(crypto_id, symbol)
    if not binance_symbol:
        return None

    try:
        data = _get_json_fast(f"{BINANCE_PUBLIC_BASE}/ticker/price", params={"symbol": binance_symbol}, ttl=3)
        price = data.get("price")
        return float(price) if price is not None else None
    except Exception as e:
        print(f"[PRICE_CHECKER] Binance fast price error: {e}")
        return None


def get_fast_market_chart(crypto_id: str, currency: str = "usd", days: int = 7, symbol: str | None = None) -> dict | None:
    """Velas rápidas de Binance para chart en USD; retorna None si no aplica."""
    if currency.lower() != "usd":
        return None

    binance_symbol = binance_symbol_for_coin(crypto_id, symbol)
    if not binance_symbol:
        return None

    interval, limit = BINANCE_INTERVALS.get(days, ("1h", 168))
    try:
        params = {"symbol": binance_symbol, "interval": interval, "limit": limit}
        klines = _get_json_fast(f"{BINANCE_PUBLIC_BASE}/uiKlines", params=params, ttl=15)
        prices = []
        for k in klines:
            prices.append([k[0], float(k[4])])
        return {"prices": prices, "market_caps": [], "total_volumes": []}
    except Exception as e:
        print(f"[PRICE_CHECKER] Binance fast chart error: {e}")
        return None


def get_prices(crypto_ids: list[str], currencies: list[str]) -> dict:
    """Obtiene precios actuales desde CoinGecko.
    Retorna dict como: {"bitcoin": {"usd": 65000, "cop": 250000000}}
    """
    if not crypto_ids or not currencies:
        return {}

    params = {
        "ids": ",".join(crypto_ids),
        "vs_currencies": ",".join(currencies),
    }
    try:
        data = _get_json(f"{COINGECKO_BASE}/simple/price", params=params, ttl=15)
        return data
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo precios: {e}")
        return {}


def search_cryptos(query: str) -> list[dict]:
    """Busca criptomonedas por nombre o símbolo."""
    try:
        data = _get_json(f"{COINGECKO_BASE}/search", params={"query": query}, ttl=120)
        coins = data.get("coins", [])
        return [{"id": c["id"], "name": c["name"], "symbol": c["symbol"], "thumb": c["thumb"]} for c in coins[:15]]
    except Exception as e:
        print(f"[PRICE_CHECKER] Error buscando cryptos: {e}")
        return []


def get_supported_currencies() -> list[str]:
    """Retorna las monedas fiat/cripto soportadas por CoinGecko."""
    try:
        data = _get_json(f"{COINGECKO_BASE}/simple/supported_vs_currencies", ttl=3600)
        return data
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo monedas soportadas: {e}")
        return ["usd", "cop", "eur", "btc", "eth"]


def get_market_chart(crypto_id: str, currency: str, days: int = 7) -> dict:
    """Obtiene datos históricos de precio para graficar."""
    try:
        params = {"vs_currency": currency, "days": days}
        data = _get_json(f"{COINGECKO_BASE}/coins/{crypto_id}/market_chart", params=params, ttl=300)
        return {
            "prices": data.get("prices", []),
            "market_caps": data.get("market_caps", []),
            "total_volumes": data.get("total_volumes", []),
        }
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo market chart: {e}")
        return {"prices": [], "market_caps": [], "total_volumes": []}


def get_top_coins(currency: str = "usd", count: int = 10) -> list[dict]:
    """Obtiene las top criptomonedas con precio, cambio 24h y sparkline."""
    try:
        params = {
            "vs_currency": currency,
            "order": "market_cap_desc",
            "per_page": count,
            "page": 1,
            "sparkline": "true",
            "price_change_percentage": "24h",
        }
        coins = _get_json(f"{COINGECKO_BASE}/coins/markets", params=params, ttl=30)
        return [
            {
                "id": c["id"],
                "name": c["name"],
                "symbol": c["symbol"].upper(),
                "image": c["image"],
                "current_price": c["current_price"],
                "price_change_percentage_24h": c.get("price_change_percentage_24h", 0),
                "market_cap": c.get("market_cap", 0),
                "sparkline": c.get("sparkline_in_7d", {}).get("price", []),
            }
            for c in coins
        ]
    except Exception as e:
        print(f"[PRICE_CHECKER] Error obteniendo top coins: {e}")
        return []

