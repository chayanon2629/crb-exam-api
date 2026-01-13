# CRB Exam API (Render + Postgres)

## Endpoints
- GET /users
- POST /users
- POST /auth/login
- GET /bookings
- POST /bookings
- PATCH /bookings/:id
- DELETE /bookings/:id

## ENV (Render > Environment)
- DATABASE_URL = (จาก Render Postgres)
- FRONTEND_ORIGIN = https://<your-pages>.pages.dev (หรือโดเมนจริง)
- PORT = 10000 (Render มักตั้งให้เอง)

## Deploy บน Render (สั้นมาก)
1) สร้าง Render Postgres แล้วคัดลอก DATABASE_URL
2) New > Web Service > เลือก repo นี้
3) Build Command: npm install
4) Start Command: npm start
5) ตั้ง ENV: DATABASE_URL, FRONTEND_ORIGIN
6) Deploy แล้วเอา URL ไปใส่หน้าเว็บ: API_BASE_URL = 'https://<service>.onrender.com'

หมายเหตุ: ระบบจะ CREATE TABLE IF NOT EXISTS ให้อัตโนมัติ
