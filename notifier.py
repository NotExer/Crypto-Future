import smtplib
import os
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart


def send_email(to_email: str, subject: str, body_html: str) -> bool:
    smtp_server = os.getenv("SMTP_SERVER", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_email = os.getenv("SMTP_EMAIL")
    smtp_password = os.getenv("SMTP_PASSWORD")

    if not smtp_email or not smtp_password:
        print(f"[NOTIFIER] SMTP no configurado. Alerta pendiente para {to_email}")
        print(f"  Asunto: {subject}")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = smtp_email
    msg["To"] = to_email
    msg.attach(MIMEText(body_html, "html"))

    try:
        with smtplib.SMTP(smtp_server, smtp_port) as server:
            server.starttls()
            server.login(smtp_email, smtp_password)
            server.sendmail(smtp_email, to_email, msg.as_string())
        print(f"[NOTIFIER] Email enviado a {to_email}")
        return True
    except Exception as e:
        print(f"[NOTIFIER] Error enviando email: {e}")
        return False


def build_alert_email(crypto_name: str, currency: str, current_price: float, direction: str, threshold: float) -> tuple[str, str]:
    arrow = "⬆️" if direction == "above" else "⬇️"
    action = "superó el tope alto" if direction == "above" else "cayó por debajo del tope bajo"

    subject = f"{arrow} {crypto_name} {action} ({currency.upper()} {current_price:,.2f})"

    body = f"""
    <html>
    <body style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px; border-radius: 12px; color: white; text-align: center;">
            <h1 style="margin: 0; font-size: 48px;">{arrow}</h1>
            <h2 style="margin: 10px 0;">Alerta de Precio - {crypto_name}</h2>
        </div>
        <div style="background: #f8f9fa; padding: 25px; border-radius: 0 0 12px 12px;">
            <p style="font-size: 18px; color: #333;"><strong>{crypto_name}</strong> {action}.</p>
            <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
                <tr>
                    <td style="padding: 10px; border-bottom: 1px solid #ddd; color: #666;">Precio actual</td>
                    <td style="padding: 10px; border-bottom: 1px solid #ddd; font-weight: bold; text-align: right;">
                        {currency.upper()} {current_price:,.2f}
                    </td>
                </tr>
                <tr>
                    <td style="padding: 10px; border-bottom: 1px solid #ddd; color: #666;">Umbral configurado</td>
                    <td style="padding: 10px; border-bottom: 1px solid #ddd; font-weight: bold; text-align: right;">
                        {currency.upper()} {threshold:,.2f}
                    </td>
                </tr>
            </table>
            <p style="color: #999; font-size: 12px;">Esta alerta fue desactivada automáticamente. Puedes crear una nueva desde la app.</p>
        </div>
    </body>
    </html>
    """
    return subject, body
