# F1 Visualizer — Telemetry & Race Strategy Hub

An interactive Formula 1 telemetry visualizer and race strategy application powered by **FastF1**, **FastAPI**, and **Next.js** (TypeScript + Tailwind CSS).

## Current Features

- **Year & Round Selection Hub (`/`)**
  - Browse FIA Formula 1 seasons (2018–present)
  - Search and filter Grand Prix rounds with Sprint weekend badges
  - Inspect weekend sessions (`FP1`, `FP2`, `FP3`, `Qualifying`, `Sprint`, `Race`) and launch into the **Replay** view
- **Live Track Replay & Timing Sheet (`/replay`)**
  - Top-down SVG circuit map oriented using FastF1 circuit rotation
  - Track divided and labeled by **Sector 1**, **Sector 2**, and **Sector 3** with collision-free label placement
  - **Start / Finish** line marker, **Pit Entrance**, **Pit Exit**, and pit lane path (when available in session telemetry)
  - All 20 drivers rendered as team-colored circles with 3-letter abbreviations and 60 FPS interpolated movement
  - **Play / Pause**, **Reset**, timeline scrubber, and playback speed selector (`1x`, `2x`, `5x`, `10x`, `20x`) starting from Lights Out
  - Single-column **Interval (Gap to Ahead)** timing sheet initialized by `GridPosition`, updated every 1 second to `0.001s` precision, with smooth overtake slide animations and 3-second gain/loss highlights
  - Session switcher (`Race`, `Qualifying`, `Sprint`, `Practice 1`)

---

## Project Structure

```text
f1_visualizer/
├── backend/
│   ├── main.py                   # FastAPI app & REST endpoints
│   ├── services/
│   │   ├── track_service.py      # FastF1 track layout, sectors, pit & label placement
│   │   └── replay_service.py     # 1s resampled driver positions, order & interval gaps
│   ├── requirements.txt
│   ├── .env.example
│   └── Dockerfile
├── frontend/
│   ├── src/app/                 # Next.js App Router pages (/, /replay)
│   ├── src/components/          # WeekendHub, TrackMapView
│   ├── src/lib/                 # Typed API client & interfaces
│   └── Dockerfile
└── compose.yml                  # Multi-container Docker Compose setup
```

---

## Environment Setup

### Backend (`backend/.env`)
FastF1 3.10+ requires Formula 1 account credentials (`F1_USERNAME` and `F1_PASSWORD`) to fetch session telemetry.

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`:
```env
F1_USERNAME=your-email@example.com
F1_PASSWORD=your-password
```

### Frontend (`frontend/.env.local`, optional)
Defaults to `http://localhost:8000` if omitted:
```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

---

## Running with Docker Compose

```bash
docker compose up --build
```

- **Frontend:** `http://localhost:3000`
- **Backend API:** `http://localhost:8000` (Swagger UI at `http://localhost:8000/docs`)

---

## Running Locally (Without Docker)

### 1. Backend (Port `8000`)
```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --reload --port 8000
```

### 2. Frontend (Port `3000`)
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Backend health check |
| `GET` | `/api/years` | Supported seasons (`2018`–present) |
| `GET` | `/api/schedule/{year}` | Grand Prix rounds and sessions for a season |
| `GET` | `/api/track/{year}/{round_number}?session=Race` | Top-down track coordinates, sectors 1–3, start/finish, and pit entrance/exit |
| `GET` | `/api/replay/{year}/{round_number}?session=Race` | 1s resampled `(X, Y)` driver positions, team colors, live running order, and intervals |
