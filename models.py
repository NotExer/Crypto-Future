from flask_sqlalchemy import SQLAlchemy
from datetime import datetime, timezone

db = SQLAlchemy()


class Alert(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    crypto_id = db.Column(db.String(50), nullable=False)        # e.g. "bitcoin"
    crypto_name = db.Column(db.String(100), nullable=False)      # e.g. "Bitcoin"
    currency = db.Column(db.String(10), nullable=False)           # e.g. "usd", "cop"
    price_above = db.Column(db.Float, nullable=True)
    price_below = db.Column(db.Float, nullable=True)
    email = db.Column(db.String(200), nullable=False)
    active = db.Column(db.Boolean, default=True)
    triggered_above = db.Column(db.Boolean, default=False)
    triggered_below = db.Column(db.Boolean, default=False)
    created_at = db.Column(db.DateTime, default=lambda: datetime.now(timezone.utc))

    def to_dict(self):
        return {
            "id": self.id,
            "crypto_id": self.crypto_id,
            "crypto_name": self.crypto_name,
            "currency": self.currency.upper(),
            "price_above": self.price_above,
            "price_below": self.price_below,
            "email": self.email,
            "active": self.active,
            "triggered_above": self.triggered_above,
            "triggered_below": self.triggered_below,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
