# Crypto Future - Alertas de Precio

Aplicación web que monitorea precios de criptomonedas en tiempo real usando la API de CoinGecko y envía notificaciones por correo electrónico cuando el precio supera o baja de un umbral configurado.

##  Preview

**Visita el sitio:**  [https://crypto-future-olive.vercel.app](https://crypto-future-olive.vercel.app)

## Características

- Búsqueda de criptomonedas por nombre o símbolo
- Soporte para múltiples monedas (USD, COP, EUR, BTC, ETH, etc.)
- Alerta de tope alto (cuando el precio supera un valor)
- Alerta de tope bajo (cuando el precio cae debajo de un valor)
- Notificaciones por correo electrónico
- Monitoreo automático en segundo plano

## Instalación

```bash
# Instalar dependencias
pip install -r requirements.txt

# Configurar email (copiar y editar .env)
copy .env.example .env
# Editar .env con tus credenciales SMTP

# Ejecutar
python app.py
```

La app estará disponible en **http://localhost:5000**
```
SMTP_SERVER=smtp.gmail.com
SMTP_PORT=587
SMTP_EMAIL=tu_correo@gmail.com
SMTP_PASSWORD=tu_contraseña_de_aplicacion
```

> **Nota:** Sin configurar el email, las alertas se imprimirán en la consola pero no se enviarán por correo.

## Estructura

```
├── app.py              # Servidor Flask y rutas API
├── models.py           # Modelo de base de datos (SQLite)
├── price_checker.py    # Integración con CoinGecko API
├── notifier.py         # Envío de emails
├── scheduler.py        # Chequeo periódico de alertas
├── templates/
│   └── index.html      # Interfaz web
├── static/
│   ├── style.css       # Estilos
│   └── app.js          # Lógica del frontend
├── requirements.txt
└── .env.example
```
