# Signup Page — Implementation Progress

## Overview
Creating an Airbnb-style Signup page with server-side validation using `express-validator`, matching the design from the reference image.

---

## Plan & Progress

| # | Step | Status | Files |
|---|------|--------|-------|
| 1 | Install dependencies (`express-validator`, `bcryptjs`) | ✅ DONE | `package.json` |
| 2 | Create User model | ✅ DONE | `Models/user.js` |
| 3 | Create Signup view (EJS template) | ✅ DONE | `views/auth/signup.ejs` |
| 4 | Create validation middleware | ✅ DONE | `validators/authValidator.js` |
| 5 | Update Auth Controller (getSignup, postSignup) | ✅ DONE | `controllers/authController.js` |
| 6 | Update Auth Router (GET & POST /signup) | ✅ DONE | `routes/authRouter.js` |
| 7 | Update Nav & Login page links (SignUp link on Login page) | ✅ DONE | `views/partials/nav.ejs`, `views/auth/login.ejs` |
| 8 | Add `/signup` to public paths | ✅ DONE | `app.js` |

---

## Detailed Steps

### Step 1 — Install Dependencies
- Run: `npm install express-validator bcryptjs`
- `express-validator` → for form validation
- `bcryptjs` → for hashing passwords before saving to DB

### Step 2 — Create User Model (`Models/user.js`)
- Mongoose schema with fields:
  - `firstName` (String, required)
  - `lastName` (String, required)
  - `email` (String, required, unique)
  - `password` (String, required, hashed)
  - `role` (String, enum: ["guest", "host"], default: "guest")
- Add unique index on email

### Step 3 — Create Signup View (`views/auth/signup.ejs`)
- Form fields: First Name, Last Name, Email, Password, Confirm Password
- Role radio buttons (Guest / Host)
- Terms & conditions checkbox
- Red error alert box at top with list of validation errors
- "Already have an account?" link to /login
- Styled with Tailwind CSS to match existing design

### Step 4 — Create Validation Middleware (`validators/authValidator.js`)
Using `express-validator`:
- **firstName** — notEmpty, isLength({ min: 2 })
- **lastName** — notEmpty, isLength({ min: 2 })
- **email** — isEmail, normalizeEmail, custom check for existing user in DB
- **password** — isLength({ min: 8 }), matches uppercase, matches number, matches special char
- **confirmPassword** — custom: must match password
- **role** — isIn(["guest", "host"])
- **terms** — custom: must be checked

### Step 5 — Update Auth Controller
- Add `getSignup` — renders `auth/signup` with empty errors & old input
- Add `postSignup` — runs validationResult, if errors re-render with messages & old values, if valid hash password & save user & redirect to /login

### Step 6 — Update Auth Router
- `authRouter.get("/signup", authController.getSignup)`
- `authRouter.post("/signup", signupValidation, authController.postSignup)`

### Step 7 — Update Nav
- Add "SignUp" link/button next to "Login" in the navbar (only shown when logged out)

### Step 8 — Add `/signup` to Public Paths (`app.js`)
- Change `publicPaths` from `["/home", "/login"]` to `["/home", "/login", "/signup"]`

---

## Notes
- Login page validation is **not** in scope — will be done later.
- Confirm Password is **not** stored in DB — only used for client-side matching.
