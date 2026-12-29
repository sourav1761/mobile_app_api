# Commercial Billing — Mobile API

An independent Express.js backend that connects the Android mobile billing application to the **same MongoDB Atlas database** used by the Windows Electron billing application.

- Database: `commercial_billing` (shared with the Windows app)
- Collections used: `products`, `bills` (read-only access to `customers`, `suppliers`, etc. is available through the service layer)
- The Windows application is never modified and continues to work exactly as before.

---

## Prerequisites

- Node.js 18 or later
- Access to the MongoDB Atlas cluster (`cluster0.73unz5t.mongodb.net`)

---

## Local Setup

```bash
cd mobile-api
npm install
cp .env.example .env
# Edit .env — set MONGODB_URI, API_SECRET
npm start
```

The server starts on `http://localhost:5000`.

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | Yes | Full Atlas connection string, including username and password |
| `DB_NAME` | No | Database name. Defaults to `commercial_billing` |
| `PORT` | No | Port to listen on. Defaults to `5000`. Render sets this automatically |
| `API_SECRET` | Yes | Long random secret shared with the Android app. Sent as `X-Api-Secret` header |
| `ALLOWED_ORIGINS` | No | Comma-separated CORS origins. Leave blank to allow all origins |

Generate `API_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Fixing the Atlas Password

If you see "bad auth: Authentication failed", the Atlas database user password has changed.

1. Go to [MongoDB Atlas](https://cloud.mongodb.com)
2. Select your project → **Database Access**
3. Click **Edit** on `souravpatidar55_db_user`
4. Click **Edit Password** → generate a new password → **Update User**
5. Update `MONGODB_URI` in `mobile-api/.env` with the new password
6. Update the same variable in Render's environment settings

> **Important:** Also update the URI in the Windows Electron app via its Settings → Database Connection screen so both apps use the new password.

---

## API Endpoints

All endpoints (except `/` and `/api/health`) require the header:
```
X-Api-Secret: <your API_SECRET value>
```

### Health

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Database connection status (no auth required) |

**Response:**
```json
{
  "success": true,
  "status": "ok",
  "database": "commercial_billing",
  "connected": true,
  "timestamp": "2025-07-18T10:30:00.000Z"
}
```

---

### Products

| Method | Path | Description |
|---|---|---|
| GET | `/api/products` | All products (optional `?search=` query) |
| GET | `/api/products/:id` | Single product by its `id` field |

**GET /api/products**
```
GET /api/products
GET /api/products?search=lipstick
GET /api/products?search=ART001
```

Response:
```json
{
  "success": true,
  "data": {
    "count": 2,
    "products": [
      {
        "id": "prod_1720000000000",
        "name": "Lipstick Red",
        "artNumber": "ART001",
        "size": "5ml",
        "category": "Cosmetics",
        "purchasePrice": 60,
        "sellingPrice": 100,
        "mrp": 120,
        "profitPercent": 15,
        "stock": 25,
        "initialStock": 50,
        "qrCode": "ART001"
      }
    ]
  }
}
```

**GET /api/products/:id**
```
GET /api/products/prod_1720000000000
```

---

### Bills

| Method | Path | Description |
|---|---|---|
| GET | `/api/bills` | Recent bills (optional `?limit=` up to 500) |
| GET | `/api/bills/last` | Most recently created bill |
| GET | `/api/bills/:billNumber` | Bill by bill number |
| POST | `/api/bills` | Create a new bill |

**GET /api/bills/last**
```json
{
  "success": true,
  "data": {
    "billNumber": "INV250718483921",
    "customerName": "Priya",
    "whatsappNumber": "9876543210",
    "items": [
      {
        "productId": "prod_1720000000000",
        "name": "Lipstick Red",
        "size": "5ml",
        "mrp": 120,
        "sellingPrice": 100,
        "purchasePrice": 60,
        "quantity": 2,
        "total": 200,
        "isCustom": false
      }
    ],
    "subtotal": 240,
    "discount": 40,
    "total": 200,
    "totalQuantity": 2,
    "createdAt": "2025-07-18T10:30:00.000Z"
  }
}
```

**POST /api/bills — Create a bill**

Request body:
```json
{
  "billNumber": "INV250718483921",
  "customerName": "Priya",
  "whatsappNumber": "9876543210",
  "items": [
    {
      "productId": "prod_1720000000000",
      "name": "Lipstick Red",
      "size": "5ml",
      "mrp": 120,
      "sellingPrice": 100,
      "purchasePrice": 60,
      "quantity": 2,
      "total": 200,
      "isCustom": false
    },
    {
      "name": "Clutcher",
      "size": "-",
      "mrp": 50,
      "sellingPrice": 35,
      "purchasePrice": 0,
      "quantity": 1,
      "total": 35,
      "isCustom": true
    }
  ]
}
```

Notes:
- `billNumber` is optional. If omitted, the server generates one using the same `INVYYMMDDxxxxxx` format as the Windows app.
- Provide `billNumber` from the mobile device for idempotency (safe retries on network failure).
- For inventory items, include `productId` and set `isCustom: false`. Stock is decremented atomically.
- For non-inventory items (custom), omit `productId` and set `isCustom: true`. Stock is not touched.
- The server recalculates `subtotal`, `discount`, `total` and `totalQuantity` from the items to prevent manipulation.
- Returns HTTP 409 if any item has insufficient stock.

Response (HTTP 201):
```json
{
  "success": true,
  "data": {
    "billNumber": "INV250718483921",
    "customerName": "Priya",
    "whatsappNumber": "9876543210",
    "items": [...],
    "subtotal": 290,
    "discount": 55,
    "total": 235,
    "totalQuantity": 3,
    "createdAt": "2025-07-18T10:30:00.000Z"
  }
}
```

---

### Stock

| Method | Path | Description |
|---|---|---|
| GET | `/api/stock` | Stock levels for all products |
| GET | `/api/stock/:productId` | Stock level for a single product |
| POST | `/api/stock/update` | Update stock for a product |

**POST /api/stock/update**

Decrement (default):
```json
{
  "productId": "prod_1720000000000",
  "quantity": 3,
  "operation": "decrement"
}
```

Set absolute value (inventory correction):
```json
{
  "productId": "prod_1720000000000",
  "quantity": 50,
  "operation": "set"
}
```

> **Note:** Use `POST /api/bills` for bill-based stock decrements — it handles stock and bill atomically in a single transaction. Use `POST /api/stock/update` only for standalone corrections.

---

## Error Responses

All errors follow the same shape:
```json
{
  "success": false,
  "error": "Human-readable error message"
}
```

| HTTP Status | Meaning |
|---|---|
| 400 | Bad request / validation error |
| 401 | Missing or invalid `X-Api-Secret` |
| 404 | Resource not found |
| 409 | Conflict — e.g. insufficient stock |
| 429 | Rate limit exceeded |
| 500 | Unexpected server error |
| 503 | Database unavailable |

---

## Running Tests

```bash
# Requires MONGODB_URI to be set in .env with valid credentials
npm test
```

The test suite:
1. Connects to MongoDB Atlas
2. Reads all products
3. Fetches bills
4. Creates a test bill with custom items only (no real stock modified)
5. Verifies the bill is saved correctly
6. Tests idempotency (duplicate bill number returns existing bill)
7. Verifies the bill has all fields expected by the Windows app
8. Cleans up the test bill
9. Confirms the Windows application source files are unchanged

---

## Render Deployment

### Create a Render Web Service

1. Go to [render.com](https://render.com) → **New Web Service**
2. Connect your GitHub repository
3. Configure:

| Setting | Value |
|---|---|
| **Root Directory** | `mobile-api` |
| **Environment** | `Node` |
| **Build Command** | `npm install` |
| **Start Command** | `npm start` |
| **Plan** | Free (or Starter for always-on) |

### Environment Variables in Render

Add these in **Environment → Environment Variables**:

| Key | Value |
|---|---|
| `MONGODB_URI` | Your full Atlas connection string |
| `DB_NAME` | `commercial_billing` |
| `API_SECRET` | Your generated secret |
| `ALLOWED_ORIGINS` | Leave blank or add your app's domain |

### Health Check

Render will automatically use:
```
GET /api/health
```

### After Deployment

Your base URL will be:
```
https://your-service-name.onrender.com
```

All endpoints:
```
https://your-service-name.onrender.com/api/health
https://your-service-name.onrender.com/api/products
https://your-service-name.onrender.com/api/bills
https://your-service-name.onrender.com/api/stock
```

---

## Android App Integration

Add the base URL and secret to your Android app's configuration (not hardcoded in source):

```
BASE_URL = https://your-service-name.onrender.com
API_SECRET = <your API_SECRET value>
```

Every HTTP request must include:
```
X-Api-Secret: <API_SECRET>
Content-Type: application/json
```

Example (Retrofit / OkHttp interceptor):
```kotlin
fun provideOkHttpClient(apiSecret: String): OkHttpClient {
    return OkHttpClient.Builder()
        .addInterceptor { chain ->
            val request = chain.request().newBuilder()
                .addHeader("X-Api-Secret", apiSecret)
                .build()
            chain.proceed(request)
        }
        .build()
}
```

---

## Project Structure

```
mobile-api/
├── src/
│   ├── config/
│   │   └── database.js        — MongoDB connection (shared client, DNS fallback)
│   ├── routes/
│   │   ├── health.routes.js
│   │   ├── products.routes.js
│   │   ├── bills.routes.js
│   │   └── stock.routes.js
│   ├── controllers/
│   │   ├── products.controller.js
│   │   ├── bills.controller.js
│   │   └── stock.controller.js
│   ├── services/
│   │   ├── products.service.js  — MongoDB operations on 'products' collection
│   │   ├── bills.service.js     — Bill creation, number generation, retrieval
│   │   └── stock.service.js     — Stock decrement and correction
│   ├── middleware/
│   │   ├── apiSecurity.js       — X-Api-Secret header validation
│   │   └── errorHandler.js      — Global error handler
│   ├── utils/
│   │   └── response.js          — Uniform JSON response helpers
│   └── server.js               — Express app + startup
├── tests/
│   └── integration.test.js     — Real database integration tests
├── tools/
│   └── extract-connection-string.cjs  — One-time Electron helper (safe to delete)
├── .env                        — Local secrets (never committed)
├── .env.example                — Template (committed)
├── .gitignore
├── package.json
└── README.md
```

---

## Compatibility with the Windows Application

Both applications share the same MongoDB database. The mobile API:

- Uses the **same collection names** (`products`, `bills`)
- Uses the **same field names** (e.g. `id` not `_id` for products, `billNumber`, `createdAt`)
- Uses the **same bill number format** (`INVYYMMDDxxxxxx`)
- Applies the **same stock rule** (`stock >= quantity` before decrement; custom items skip stock)
- Uses the **same transaction pattern** (stock decrement + bill insert are atomic)
- Excludes `_id` from all responses (matching the Windows app's `projection: { _id: 0 }`)

Bills created by the mobile app are readable by the Windows app and vice versa.
#   m o b i l e _ a p p _ a p i  
 