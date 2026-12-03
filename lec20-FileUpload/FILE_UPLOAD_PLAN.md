# House Image Upload Mechanism — Detailed Implementation Plan

## 1. Overview & Goals

Currently, homes store a single external image string (`photoUrl`) entered via a plain text `<input>` in [views/host/edit-home.ejs](views/host/edit-home.ejs).  
This plan adds a **local multi-image file upload** mechanism (supporting 1 to 5 images per house) using `multer`, while keeping full backward compatibility with existing database records that only have `photoUrl`.

### Key Requirements Covered
- **Multipart form uploads** (`enctype="multipart/form-data"`) using `multer` `diskStorage`.
- **Single & multiple images** per house (`photos: [String]`), with `photoUrl` kept in sync with the cover photo (`photos[0]`).
- **Validation & error handling** (allowed image MIME types/extensions, max file size, max file count, cleanup of orphan files if DB save fails).
- **Public static serving** of uploaded images **before** the session auth redirect middleware in [app.js](app.js).
- **Edit & Delete lifecycle** (keep selected existing photos, upload new ones, and delete removed/orphaned local files from disk).
- **UI updates** across host forms, card grids, and an interactive multi-image gallery in [views/store/home-detail.ejs](views/store/home-detail.ejs).

---

## 2. End-to-End Request Flow

```mermaid
sequenceDiagram
    autonumber
    actor Host as Host Browser
    participant App as app.js (Auth & Static)
    participant Router as routes/hostRouter.js
    participant Multer as utils/upload.js (Multer)
    participant Ctrl as controllers/hostController.js
    participant DB as MongoDB (Home Model)
    participant Disk as uploads/homes/

    Host->>App: POST /host/add-home (multipart/form-data + images)
    App->>Router: Session isLoggedIn check passes
    Router->>Multer: uploadHomeImages middleware
    alt Invalid file type / size > 5MB / > 5 files
        Multer-->>Host: Re-render host/edit-home with error alert
    else Files valid
        Multer->>Disk: Save sanitized files (timestamp-uuid.ext)
        Multer-->>Ctrl: Populates req.body & req.files
        Ctrl->>DB: Home.save({ ..., photos, photoUrl: photos[0] })
        alt DB save fails
            Ctrl->>Disk: Delete newly uploaded files (no orphans)
            Ctrl-->>Host: Re-render host/edit-home with error alert
        else DB save succeeds
            Ctrl-->>Host: Render host/homeAdded with saved home
        end
    end
```

---

## 3. Summary of Files to Create / Modify

| # | Action | File | Purpose |
|---|--------|------|---------|
| 1 | Install | `package.json` | Add `multer` dependency |
| 2 | **Create** | `utils/upload.js` | Multer `diskStorage`, file filtering, size/count limits, error wrapper, and disk cleanup helper |
| 3 | Modify | `app.js` | Serve `/uploads` statically **before** the auth redirect middleware |
| 4 | Modify | `Models/home.js` | Add `photos: [String]` field alongside `photoUrl` |
| 5 | Modify | `routes/hostRouter.js` | Attach upload middleware to `POST /host/add-home` and `POST /host/edit-home` |
| 6 | Modify | `controllers/hostController.js` | Process `req.files`, await `save()`, manage kept/removed photos on edit, clean up disk on delete/error |
| 7 | Modify | `views/host/edit-home.ejs` | Switch to `enctype="multipart/form-data"`, file input + previews, existing photo selector in edit mode, error banner |
| 8 | Modify | `views/store/home-detail.ejs` | Multi-image viewer with prev/next controls & thumbnail switcher |
| 9 | Modify | `views/store/home-list.ejs`, `views/host/host-home-list.ejs`, `views/store/favourites.ejs`, `views/host/homeAdded.ejs` | Read cover image from `home.photos[0] \|\| home.photoUrl` and optionally show photo count badge |
| 10 | Modify | `nodemon.json` (and `.gitignore`) | Ignore `uploads/` so uploads don't trigger server restarts or git tracking; rebuild Tailwind CSS |

---

## 4. Detailed Step-by-Step Plan & Code Snippets

### Step 1 — Install `multer`

Express does not parse `multipart/form-data` natively (`express.urlencoded` only handles URL-encoded payloads).

```bash
npm install multer
```

---

### Step 2 — Create Multer Configuration & Cleanup Utility (`utils/upload.js`)

Create a dedicated upload helper that:
1. Ensures `<project-root>/uploads/homes` exists on startup.
2. Generates collision-free filenames using timestamp + `crypto.randomUUID()` + validated lowercase extension.
3. Validates both `file.mimetype` and `path.extname(file.originalname)` to accept only images (`jpg`, `jpeg`, `png`, `webp`, `avif`).
4. Enforces limits (e.g., max **5 files**, max **5 MB** per file).
5. Provides `deleteLocalImages(paths)` to safely remove only files stored under `/uploads/homes/` (ignoring external URLs or missing files).

```javascript
// utils/upload.js
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const rootPath = require("./rootPathUtil");

const UPLOAD_URL_PREFIX = "/uploads/homes/";
const uploadDir = path.join(rootPath, "uploads", "homes");

// Ensure upload directory exists at startup
fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif"]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    cb(null, uniqueName);
  },
});

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ALLOWED_MIME_TYPES.has(file.mimetype) && ALLOWED_EXTENSIONS.has(ext)) {
    return cb(null, true);
  }
  cb(
    new Error(
      "Invalid file type. Only JPG, JPEG, PNG, WEBP, and AVIF images are allowed.",
    ),
  );
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB per file
    files: 5, // Maximum 5 images per request
  },
});

const toPublicImageUrl = (filename) => `${UPLOAD_URL_PREFIX}${filename}`;

/**
 * Deletes local uploaded files safely. Ignores external URLs and missing files.
 * @param {string[]} imagePaths
 */
async function deleteLocalImages(imagePaths = []) {
  const deletions = imagePaths
    .filter((p) => typeof p === "string" && p.startsWith(UPLOAD_URL_PREFIX))
    .map(async (p) => {
      // path.basename prevents path traversal
      const safeFileName = path.basename(p);
      const fullPath = path.join(uploadDir, safeFileName);
      try {
        await fs.promises.unlink(fullPath);
      } catch (err) {
        if (err.code !== "ENOENT") {
          console.error(`Failed to delete file ${fullPath}:`, err);
        }
      }
    });

  await Promise.all(deletions);
}

module.exports = {
  upload,
  toPublicImageUrl,
  deleteLocalImages,
};
```

---

### Step 3 — Serve `/uploads` Statically in `app.js`

**Critical placement:** In [app.js](app.js), lines 80–90 redirect unauthenticated requests unless `req.path` matches `publicPaths`.  
Static assets must be registered **before** that auth middleware (right next to `public` on line 30) so unauthenticated visitors browsing `/home` or `/home/:homeId` can load uploaded house images without being redirected to `/login`.

```javascript
// app.js (around line 30)
app.use(express.static(path.join(rootPath, "public")));
app.use("/uploads", express.static(path.join(rootPath, "uploads")));
app.use(express.urlencoded({ extended: true }));
```

*(Optional future enhancement noted: currently `/host/*` only checks `req.session.isLoggedIn`, not `req.session.user.role === "host"`. You may keep it as-is or restrict `/host` to hosts later.)*

---

### Step 4 — Update the `Home` Schema (`Models/home.js`)

Keep `photoUrl` as the cover/primary image URL and add `photos: [String]` for multi-image support.  
This ensures existing MongoDB records and any view reading `home.photoUrl` continue working without migration.

```javascript
// Models/home.js
const { default: mongoose } = require("mongoose");

const homeSchema = new mongoose.Schema({
  name: { type: String, required: true },
  price: { type: String, required: true },
  location: { type: String, required: true },
  rating: Number,
  photoUrl: String, // Cover image (always synced to photos[0] for new/edited homes)
  photos: {
    type: [String],
    default: [],
  },
  description: String,
});
```

---

### Step 5 — Wire Multer Middleware & Error Handling in `routes/hostRouter.js`

Instead of letting Multer errors fall through to a generic Express error page, wrap `upload.array("photos", 5)` in a small middleware in [routes/hostRouter.js](routes/hostRouter.js) (or in `utils/upload.js`) that formats `MulterError` messages and attaches `req.uploadError` (or passes cleanly to the controller so the controller can re-render the form with existing input and error feedback).

Passing `req.uploadError` to the controller is especially clean because `postEditHome` can fetch the original `Home` from MongoDB to preserve existing thumbnails when re-rendering the edit form!

```javascript
// utils/upload.js (add this middleware helper)
function handleHomeImagesUpload(req, res, next) {
  upload.array("photos", 5)(req, res, (err) => {
    if (!err) {
      return next();
    }

    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        req.uploadError = "Each image must be 5 MB or smaller.";
      } else if (err.code === "LIMIT_FILE_COUNT") {
        req.uploadError = "You can upload up to 5 images at a time.";
      } else {
        req.uploadError = `Upload error: ${err.message}`;
      }
    } else {
      req.uploadError = err.message || "Failed to upload image(s).";
    }
    next();
  });
}
```

Then in [routes/hostRouter.js](routes/hostRouter.js):

```javascript
// routes/hostRouter.js
const express = require("express");
const hostController = require("../controllers/hostController");
const { handleHomeImagesUpload } = require("../utils/upload");

const hostRouter = express.Router();

hostRouter.get("/add-home", hostController.getAddHome);
hostRouter.get("/host-home-list", hostController.getHostHomeList);

hostRouter.post("/add-home", handleHomeImagesUpload, hostController.postAddHome);
hostRouter.get("/edit-home/:homeId", hostController.getEditHome);
hostRouter.post("/edit-home", handleHomeImagesUpload, hostController.postEditHome);
hostRouter.post("/delete-home/:homeId", hostController.postDeleteHome);

module.exports = hostRouter;
```

---

### Step 6 — Update `controllers/hostController.js`

Key improvements needed in [controllers/hostController.js](controllers/hostController.js):
1. **Remove stale import**: Line 3 (`const { addedHomes } = require("../Models/home");`) is undefined and unused.
2. **Fix redirect typo**: Line 88 (`res.redirect("host/host-home=list")`) should be `res.redirect("/host/host-home-list")`.
3. **`getAddHome`**: Pass `errorMessage: null` and `home: null`.
4. **`postAddHome`**:
   - If `req.uploadError` is set, or no image was uploaded (`req.files.length === 0`), delete any partially uploaded files and re-render `host/edit-home` (`status(422)`) with `errorMessage` and `home: req.body` so the host doesn't lose typed fields.
   - Map `req.files` to `photos = req.files.map((file) => toPublicImageUrl(file.filename))`.
   - Set `photoUrl: photos[0]`.
   - `await home.save()` inside `try/catch`; on failure, delete the uploaded files before rendering the error.
5. **`postEditHome`**:
   - Read `keepPhotos` from `req.body` (normalized to an array, since a single checked checkbox arrives as a `string`, multiple checkboxes arrive as `string[]`, and zero checked checkboxes arrive as `undefined`).
   - Combine `keptExistingPhotos` + `newlyUploadedPhotos` (and enforce max 5 total photos if desired, deleting excess newly uploaded files if exceeded).
   - Validate that at least 1 photo remains (or handle gracefully).
   - After `await home.save()` succeeds, compute which old local photos were unchecked/removed and call `await deleteLocalImages(removedPhotos)`.
6. **`postDeleteHome`**:
   - After `const deletedHome = await Home.findOneAndDelete({ _id: homeId })`, collect `[...(deletedHome.photos || []), deletedHome.photoUrl]` (deduplicated) and call `await deleteLocalImages(...)`.

```javascript
// controllers/hostController.js (core handlers)
const Home = require("../Models/home");
const { toPublicImageUrl, deleteLocalImages } = require("../utils/upload");

const normalizeStringArray = (val) => {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
};

exports.getAddHome = (req, res) => {
  res.render("host/edit-home", {
    title: "Add Home",
    currentPage: "addHome",
    editing: false,
    home: null,
    errorMessage: null,
  });
};

exports.postAddHome = async (req, res) => {
  const { name, price, location, rating, description } = req.body;
  const uploadedPaths = (req.files || []).map((file) =>
    toPublicImageUrl(file.filename),
  );

  if (req.uploadError) {
    await deleteLocalImages(uploadedPaths);
    return res.status(422).render("host/edit-home", {
      title: "Add Home",
      currentPage: "addHome",
      editing: false,
      home: { name, price, location, rating, description },
      errorMessage: req.uploadError,
    });
  }

  if (uploadedPaths.length === 0) {
    return res.status(422).render("host/edit-home", {
      title: "Add Home",
      currentPage: "addHome",
      editing: false,
      home: { name, price, location, rating, description },
      errorMessage: "Please upload at least one image for the home.",
    });
  }

  try {
    const home = new Home({
      name,
      price,
      location,
      rating,
      photos: uploadedPaths,
      photoUrl: uploadedPaths[0],
      description,
    });

    const savedHome = await home.save();
    return res.render("host/homeAdded", {
      addedHome: savedHome,
      title: "Home Added",
      currentPage: "homeAdded",
    });
  } catch (err) {
    console.error("Error while saving home:", err);
    await deleteLocalImages(uploadedPaths);
    return res.status(500).render("host/edit-home", {
      title: "Add Home",
      currentPage: "addHome",
      editing: false,
      home: { name, price, location, rating, description },
      errorMessage: "Could not save home. Please check all required fields.",
    });
  }
};

exports.postEditHome = async (req, res) => {
  const { id, name, price, location, rating, description, keepPhotos } =
    req.body;
  const uploadedPaths = (req.files || []).map((file) =>
    toPublicImageUrl(file.filename),
  );

  try {
    const home = await Home.findById(id);
    if (!home) {
      await deleteLocalImages(uploadedPaths);
      return res.redirect("/host/host-home-list");
    }

    const existingPhotos =
      home.photos && home.photos.length > 0
        ? home.photos
        : home.photoUrl
          ? [home.photoUrl]
          : [];

    if (req.uploadError) {
      await deleteLocalImages(uploadedPaths);
      return res.status(422).render("host/edit-home", {
        editing: true,
        home: {
          _id: home._id,
          name,
          price,
          location,
          rating,
          description,
          photos: existingPhotos,
          photoUrl: home.photoUrl,
        },
        title: "Edit Home",
        currentPage: "edit-home",
        errorMessage: req.uploadError,
      });
    }

    // Only keep photos that both belonged to this home and were checked in the form
    const keptSet = new Set(normalizeStringArray(keepPhotos));
    const keptPhotos = existingPhotos.filter((img) => keptSet.has(img));
    const updatedPhotos = [...keptPhotos, ...uploadedPaths];

    if (updatedPhotos.length === 0) {
      return res.status(422).render("host/edit-home", {
        editing: true,
        home: {
          _id: home._id,
          name,
          price,
          location,
          rating,
          description,
          photos: existingPhotos,
          photoUrl: home.photoUrl,
        },
        title: "Edit Home",
        currentPage: "edit-home",
        errorMessage: "A home must have at least one photo.",
      });
    }

    if (updatedPhotos.length > 5) {
      await deleteLocalImages(uploadedPaths);
      return res.status(422).render("host/edit-home", {
        editing: true,
        home: {
          _id: home._id,
          name,
          price,
          location,
          rating,
          description,
          photos: existingPhotos,
          photoUrl: home.photoUrl,
        },
        title: "Edit Home",
        currentPage: "edit-home",
        errorMessage: "Maximum 5 images allowed per home. Uncheck some existing photos or upload fewer files.",
      });
    }

    home.name = name;
    home.price = price;
    home.location = location;
    home.rating = rating;
    home.description = description;
    home.photos = updatedPhotos;
    home.photoUrl = updatedPhotos[0];

    await home.save();

    // Clean up local files that were unchecked/removed
    const removedPhotos = existingPhotos.filter(
      (img) => !updatedPhotos.includes(img),
    );
    await deleteLocalImages(removedPhotos);

    return res.redirect("/host/host-home-list");
  } catch (err) {
    console.error("Error while updating home:", err);
    await deleteLocalImages(uploadedPaths);
    return res.redirect("/host/host-home-list");
  }
};

exports.postDeleteHome = async (req, res) => {
  const homeId = req.params.homeId;

  try {
    const deletedHome = await Home.findOneAndDelete({ _id: homeId });
    if (deletedHome) {
      const filesToDelete = [
        ...(deletedHome.photos || []),
        deletedHome.photoUrl,
      ].filter(Boolean);
      await deleteLocalImages([...new Set(filesToDelete)]);
    }
  } catch (err) {
    console.error(`Error while deleting home ${homeId}:`, err);
  }
  res.redirect("/host/host-home-list");
};
```

*(Also update `getEditHome` to pass `errorMessage: null` and redirect to `"/host/host-home-list"` if not found.)*

---

### Step 7 — Update Views

#### 7.1 `views/host/edit-home.ejs`
- Add `enctype="multipart/form-data"` on the `<form>` tag.
- Show an error alert block when `errorMessage` is truthy.
- Populate values from `home` even when `editing` is `false` (so failed form submissions retain entered text).
- In edit mode, show existing photos with a checked checkbox (`name="keepPhotos" value="<%= img %>"`) so the host can uncheck any photo to delete it.
- Add `<input type="file" name="photos" id="photos" accept="image/*" multiple>` with a small client-side `<script>` using `URL.createObjectURL` to preview newly selected images before upload.

```html
<!-- views/host/edit-home.ejs (key form changes) -->
<% if (typeof errorMessage !== 'undefined' && errorMessage) { %>
  <div class="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
    <%= errorMessage %>
  </div>
<% } %>

<form action="/host/<%= editing ? 'edit-home' : 'add-home' %>"
      method="POST"
      enctype="multipart/form-data"
      class="flex flex-col gap-4">

  <input type="text" name="name" id="name" value="<%= home ? home.name : '' %>" ... >
  <input type="text" name="price" id="price" value="<%= home ? home.price : '' %>" ... >
  <input type="text" name="location" id="location" value="<%= home ? home.location : '' %>" ... >

  <% if (editing && home) { %>
    <% const existingPhotos = (home.photos && home.photos.length) ? home.photos : (home.photoUrl ? [home.photoUrl] : []); %>
    <% if (existingPhotos.length > 0) { %>
      <div>
        <label class="block text-sm font-semibold text-slate-700 mb-2">
          Current Photos (uncheck to remove)
        </label>
        <div class="grid grid-cols-3 gap-2">
          <% existingPhotos.forEach((img) => { %>
            <label class="relative block rounded-xl overflow-hidden border border-slate-200 cursor-pointer group">
              <img src="<%= img %>" alt="Home photo" class="w-full h-24 object-cover">
              <input type="checkbox" name="keepPhotos" value="<%= img %>" checked
                     class="absolute top-2 right-2 w-4 h-4 accent-rose-600 cursor-pointer">
            </label>
          <% }) %>
        </div>
      </div>
    <% } %>
  <% } %>

  <div>
    <label for="photos" class="block text-sm font-semibold text-slate-700 mb-1.5">
      <%= editing ? 'Upload Additional Photos' : 'Upload Home Photos' %>
      <span class="text-xs font-normal text-slate-400">(Up to 5 images, max 5MB each)</span>
    </label>
    <input type="file" name="photos" id="photos" accept="image/*" multiple
           <%= editing ? '' : 'required' %>
           class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-700 file:mr-4 file:py-1.5 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-rose-50 file:text-rose-600 hover:file:bg-rose-100 cursor-pointer">
    <div id="preview-grid" class="grid grid-cols-3 gap-2 mt-3 hidden"></div>
  </div>

  <textarea name="description" id="description" ...><%= home ? home.description : '' %></textarea>
  <% if (editing && home && home._id) { %>
    <input type="hidden" name="id" value="<%= home._id %>">
  <% } %>
  ...
</form>

<script>
  const fileInput = document.getElementById("photos");
  const previewGrid = document.getElementById("preview-grid");

  fileInput?.addEventListener("change", () => {
    previewGrid.innerHTML = "";
    const files = Array.from(fileInput.files || []);
    if (files.length === 0) {
      previewGrid.classList.add("hidden");
      return;
    }
    previewGrid.classList.remove("hidden");
    files.forEach((file) => {
      const url = URL.createObjectURL(file);
      const img = document.createElement("img");
      img.src = url;
      img.alt = file.name;
      img.className = "w-full h-24 object-cover rounded-xl border border-slate-200";
      img.onload = () => URL.revokeObjectURL(url);
      previewGrid.appendChild(img);
    });
  });
</script>
```

#### 7.2 `views/store/home-detail.ejs` (Multi-Image Gallery)
In the Left Image Panel of [views/store/home-detail.ejs](views/store/home-detail.ejs), resolve the image array:

```ejs
<%
  const galleryImages = (home.photos && home.photos.length > 0)
    ? home.photos
    : (home.photoUrl ? [home.photoUrl] : ["https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=1600&q=80"]);
%>
```

- Display `galleryImages[0]` in the main `<img id="main-home-image">`.
- If `galleryImages.length > 1`, show:
  - Previous (`‹`) and Next (`›`) buttons + an image counter badge (`1 / 4`).
  - A compact horizontal thumbnail strip at the bottom-left so clicking any thumbnail switches `#main-home-image`.

#### 7.3 Card Grid Views (`home-list.ejs`, `host-home-list.ejs`, `favourites.ejs`) & `homeAdded.ejs`
In all three card views, use the cover image with a fallback to `home.photoUrl`:

```ejs
<% const coverImage = (home.photos && home.photos.length > 0) ? home.photos[0] : home.photoUrl; %>
<img src="<%= coverImage %>" alt="<%= home.name %>"
     class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
     onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=800&q=80';">
```

Optionally display a small badge in the top-right corner of the card image when `home.photos && home.photos.length > 1` (e.g., `1 / <%= home.photos.length %> photos`).  
In [views/host/homeAdded.ejs](views/host/homeAdded.ejs), optionally render the uploaded cover image thumbnail above the home name.

---

### Step 8 — Project Config & Styling Build

1. **`nodemon.json`**: Ignore `uploads/` (and fix the trailing comma in `"node_modules/,"`) so saving uploaded images doesn't cause unnecessary restarts:
   ```json
   {
     "watch": ["."],
     "ext": "js,json,ejs",
     "ignore": ["node_modules/", "data/", "uploads/"],
     "exec": "node app.js"
   }
   ```
2. **`.gitignore`**: Add `uploads/` (if using Git) so local test uploads are not committed.
3. **Rebuild Tailwind CSS**: Because [tailwind.config.js](tailwind.config.js) scans `./views/**/*.{html,js,ejs}`, run the Tailwind build after updating `.ejs` templates so any newly introduced utility classes (e.g., `file:mr-4`, `accent-rose-600`, gallery controls) are compiled into [public/output.css](public/output.css):
   ```bash
   npx tailwindcss -i ./views/input.css -o ./public/output.css
   ```

---

## 5. Verification Checklist

After implementation, verify the following scenarios manually:
1. **Single & Multiple Upload (Add Home):** Create a home with 1 image and another with 3–5 images; confirm files are created in `uploads/homes/` and saved as `/uploads/homes/...` in MongoDB.
2. **Public Visibility:** Log out and visit `/home` and `/home/:homeId`; confirm uploaded images load with HTTP `200` (not redirected to `/login`).
3. **Detail Gallery:** On `/home/:homeId` for a multi-image home, cycle through images using prev/next buttons and thumbnails.
4. **Validation Failures:** Try uploading a `.pdf`/`.txt` file, a file > 5 MB, or > 5 files; confirm a clear error alert appears on `edit-home.ejs`, typed text is preserved, and no stray files remain in `uploads/homes/`.
5. **Edit Flow:**
   - Edit home fields without touching images → existing photos stay intact.
   - Uncheck 1 old photo and upload 1 new photo → old file is removed from `uploads/homes/`, new file appears.
   - Uncheck all photos without uploading new ones → rejected with `"A home must have at least one photo."`.
6. **Delete Flow:** Delete a home with uploaded photos → confirm the DB record is deleted and all associated local files in `uploads/homes/` are deleted.
7. **Legacy Fallback:** Existing homes in MongoDB that only have `photoUrl` still render properly on all pages.
