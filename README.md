# ✨ Family Hub & Wall Calendar

A custom, local-first family dashboard and wall calendar built for touchscreen displays (and phones/tablets on your home Wi-Fi), with subtle Disney-inspired styling and zero cloud subscriptions.

## Features
- **Home Overview:** Live clock, local 5-day weather (Open-Meteo), today’s agenda, tonight’s dinner, active countdowns, and family bulletin board.
- **Shared Family Calendar:** Skylight-style Day, Week, and Month views with family member color-coding, **runDisney training** filter, and **two-way Google Calendar sync**.
- **Family To-Do Lists:** Per-member and Household columns with due dates and tap-to-complete checkboxes.
- **Weekly Meal Planner, Recipe Box & Custom Lists:** Plan dinners Mon–Sun, save favorite recipes with ingredients, send ingredients to the categorized Grocery List in one tap, and create unlimited custom lists (Costco, Target, Home Projects, etc.).
- **Disney Trip & runDisney Hub:** Live trip countdown, auto-calculated 60-day dining & 7-day Lightning Lane milestones, day-by-day Park Itinerary, categorized Packing Checklist, and runDisney Training Tracker linked to your Google Calendar.
- **Touchscreen Drawing & Whiteboard Pad:** Smooth touch/mouse canvas with colors, brush sizes, eraser, undo, Family Doodle Gallery, and 1-tap Pin to Home Dashboard.
- **NAS Photo Frame & Night Sleep Mode:** Point to any local or NAS folder (`\\NAS\Photos\...`) for an automatic idle photo slideshow, plus scheduled overnight dim clock mode.
- **Phone Companion QR Code:** Scan the QR code in Settings from any phone on your Wi-Fi to add groceries, meals, to-dos, or events.

## Quick Start (Windows)

```powershell
# Production build & run (single port: http://localhost:3000)
npm.cmd run build
npm.cmd start
```

Or run in development mode with live reload:
```powershell
npm.cmd run dev
```

## Moving to a Raspberry Pi Later
See [RASPBERRY_PI.md](./RASPBERRY_PI.md) for the 10-minute Pi + NAS mount + Chromium kiosk setup guide.
