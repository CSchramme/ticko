<p align="center"><img src="logo.png" width="120" alt="Ticko"></p>

# Ticko

Discord-Ticket-Bot mit Web-Dashboard (Login mit Discord), für beliebig viele Server.

- **Support**: Button → Fragebogen (Fragen im Dashboard änderbar) → privater Ticket-Kanal
- **Bewerbung**: Button → privater Kanal, Bewerber lädt sein PDF hoch (andere Dateien werden gelöscht)
- **Dashboard**: Panel-Kanal, Embed-Text/Farbe, Kategorie, Team-Rolle, Fragen, Button-Texte

## 1. Discord-Bot anlegen

1. https://discord.com/developers/applications → **New Application** → Name `Ticko`
2. **General Information**: `logo.png` als App-Icon hochladen
3. **Bot**: Token kopieren (→ `DISCORD_TOKEN`), **Message Content Intent** einschalten
4. **OAuth2**: Client ID und Client Secret kopieren, unter **Redirects** eintragen:
   `https://deine-domain.de/callback` (lokal: `http://localhost:3090/callback`)

## 2. Lokal testen (Windows)

```powershell
git clone https://github.com/CSchramme/ticko.git
cd ticko
npm install
copy .env.example .env   # dann .env ausfüllen, BASE_URL=http://localhost:3090
npm start
```

Dann http://localhost:3090 öffnen.

## 3. Auf einem Server (VPS) betreiben

Voraussetzung: Linux-VPS (z. B. Hetzner, Netcup) und eine Domain, deren A-Record auf die Server-IP zeigt.

```bash
# einmalig Docker installieren
curl -fsSL https://get.docker.com | sh

git clone https://github.com/CSchramme/ticko.git
cd ticko
cp .env.example .env
nano .env          # Token, Client ID/Secret, DOMAIN und BASE_URL=https://DOMAIN eintragen
docker compose up -d --build
```

HTTPS-Zertifikat holt sich Caddy automatisch. Ports 80 und 443 müssen offen sein.

**Updates einspielen:**

```bash
cd ticko && git pull && docker compose up -d --build
```

**Logs ansehen:** `docker compose logs -f bot`

Einstellungen der Server liegen in `data/` – bleiben bei Updates erhalten.
