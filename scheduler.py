from models import db, Alert
from price_checker import get_prices
from notifier import send_email, build_alert_email


def check_alerts(app):
    """Revisa todas las alertas activas y envía notificaciones si se cumplen."""
    with app.app_context():
        active_alerts = Alert.query.filter_by(active=True).all()
        if not active_alerts:
            return

        crypto_ids = list({a.crypto_id for a in active_alerts})
        currencies = list({a.currency for a in active_alerts})
        prices = get_prices(crypto_ids, currencies)

        if not prices:
            return

        for alert in active_alerts:
            price_data = prices.get(alert.crypto_id, {})
            current_price = price_data.get(alert.currency)
            if current_price is None:
                continue

            # Chequear tope alto
            if alert.price_above and not alert.triggered_above and current_price >= alert.price_above:
                subject, body = build_alert_email(
                    alert.crypto_name, alert.currency, current_price, "above", alert.price_above
                )
                send_email(alert.email, subject, body)
                alert.triggered_above = True
                if not alert.price_below or alert.triggered_below:
                    alert.active = False

            # Chequear tope bajo
            if alert.price_below and not alert.triggered_below and current_price <= alert.price_below:
                subject, body = build_alert_email(
                    alert.crypto_name, alert.currency, current_price, "below", alert.price_below
                )
                send_email(alert.email, subject, body)
                alert.triggered_below = True
                if not alert.price_above or alert.triggered_above:
                    alert.active = False

        db.session.commit()
        print(f"[SCHEDULER] Chequeadas {len(active_alerts)} alertas activas")
