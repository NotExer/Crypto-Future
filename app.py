import os
from concurrent.futures import ThreadPoolExecutor
from flask import Flask, render_template, request, jsonify, send_from_directory
from dotenv import load_dotenv
from apscheduler.schedulers.background import BackgroundScheduler
from models import db, Alert
from price_checker import (
    search_cryptos,
    get_prices,
    get_supported_currencies,
    get_market_chart,
    get_top_coins,
    get_fast_price,
    get_fast_market_chart,
)
from scheduler import check_alerts

load_dotenv()

app = Flask(__name__)
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///alerts.db"
db.init_app(app)

with app.app_context():
    db.create_all()

# --- Scheduler ---
interval = int(os.getenv("CHECK_INTERVAL", "60"))
sched = BackgroundScheduler(daemon=True)
sched.add_job(check_alerts, "interval", seconds=interval, args=[app], id="price_check")
sched.start()


# --- Routes ---

@app.route("/")
def index():
    def fetch_bootstrap():
        try:
            with ThreadPoolExecutor(max_workers=2) as executor:
                chart_future = executor.submit(get_fast_market_chart, "bitcoin", "usd", 7, "BTC")
                price_future = executor.submit(get_fast_price, "bitcoin", "usd", "BTC")

                chart = chart_future.result() or get_market_chart("bitcoin", "usd", 7)
                price = price_future.result()

                prices = {"bitcoin": {"usd": price if price is not None else None}}

            return {
                "market": [],
                "chart": chart,
                "prices": {
                    "bitcoin": prices.get("bitcoin", {}).get("usd"),
                    "ethereum": None,
                    "binancecoin": None,
                },
            }
        except Exception as exc:
            print(f"[APP] Bootstrap data error: {exc}")
            return {"market": [], "chart": {"prices": []}, "prices": {}}

    bootstrap = fetch_bootstrap()
    return render_template("index.html", initial_data=bootstrap)


@app.route("/icon.png")
def site_icon():
    return send_from_directory(app.root_path, "icon.png", mimetype="image/png")


@app.route("/api/search", methods=["GET"])
def api_search():
    query = request.args.get("q", "")
    if len(query) < 2:
        return jsonify([])
    return jsonify(search_cryptos(query))


@app.route("/api/currencies", methods=["GET"])
def api_currencies():
    return jsonify(get_supported_currencies())


@app.route("/api/price", methods=["GET"])
def api_price():
    crypto_id = request.args.get("crypto_id", "")
    currency = request.args.get("currency", "usd")
    symbol = request.args.get("symbol", "")
    if not crypto_id:
        return jsonify({"error": "crypto_id requerido"}), 400
    price = get_fast_price(crypto_id, currency, symbol or None)
    if price is None:
        prices = get_prices([crypto_id], [currency])
        price = prices.get(crypto_id, {}).get(currency)
    return jsonify({"price": price})


@app.route("/api/market_chart", methods=["GET"])
def api_market_chart():
    crypto_id = request.args.get("crypto_id", "bitcoin")
    currency = request.args.get("currency", "usd")
    days = request.args.get("days", 7, type=int)
    symbol = request.args.get("symbol", "")
    fast_chart = get_fast_market_chart(crypto_id, currency, days, symbol or None)
    return jsonify(fast_chart or get_market_chart(crypto_id, currency, days))


@app.route("/api/top_coins", methods=["GET"])
def api_top_coins():
    currency = request.args.get("currency", "usd")
    count = request.args.get("count", 10, type=int)
    return jsonify(get_top_coins(currency, count))


@app.route("/api/alerts", methods=["GET"])
def get_alerts():
    alerts = Alert.query.order_by(Alert.created_at.desc()).all()
    return jsonify([a.to_dict() for a in alerts])


@app.route("/api/alerts", methods=["POST"])
def create_alert():
    data = request.get_json()
    required = ["crypto_id", "crypto_name", "currency", "email"]
    for field in required:
        if not data.get(field):
            return jsonify({"error": f"Campo '{field}' es requerido"}), 400

    price_above = data.get("price_above")
    price_below = data.get("price_below")
    if price_above is None and price_below is None:
        return jsonify({"error": "Debes ingresar al menos un tope (alto o bajo)"}), 400

    alert = Alert(
        crypto_id=data["crypto_id"],
        crypto_name=data["crypto_name"],
        currency=data["currency"].lower(),
        price_above=float(price_above) if price_above else None,
        price_below=float(price_below) if price_below else None,
        email=data["email"],
    )
    db.session.add(alert)
    db.session.commit()
    return jsonify(alert.to_dict()), 201


@app.route("/api/alerts/<int:alert_id>", methods=["DELETE"])
def delete_alert(alert_id):
    alert = Alert.query.get_or_404(alert_id)
    db.session.delete(alert)
    db.session.commit()
    return jsonify({"ok": True})


@app.route("/api/alerts/<int:alert_id>/toggle", methods=["PATCH"])
def toggle_alert(alert_id):
    alert = Alert.query.get_or_404(alert_id)
    alert.active = not alert.active
    if alert.active:
        alert.triggered_above = False
        alert.triggered_below = False
    db.session.commit()
    return jsonify(alert.to_dict())


if __name__ == "__main__":
    app.run(debug=True, port=5000)
