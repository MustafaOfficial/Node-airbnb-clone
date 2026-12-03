//core Modules
const path = require("path");
// const cookieParser = require("cookie-parser");

//External modules
const express = require("express");
const session = require("express-session");
const MongoDBStore = require("connect-mongodb-session")(session);
const multer = require("multer");
// Step 1: get the package's exported function
// const connectMongoDBSession = require("connect-mongodb-session");
// // Step 2: call it with `session`, which returns the store class
// const MongoDBStore = connectMongoDBSession(session);

//local Modules
const storeRouter = require("./routes/storeRouter");
const hostRouter = require("./routes/hostRouter");
const notFoundRouter = require("./routes/notFoundRouter");
const rootPath = require("./utils/rootPathUtil");
const authRouter = require("./routes/authRouter");
const { default: mongoose } = require("mongoose");

const MONGO_URL =
  "mongodb+srv://root:root@homescluster.xwndjiz.mongodb.net/airbnb";

const app = express();

app.set("view engine", "ejs");
app.set("views", "views");

app.use(express.static(path.join(rootPath, "public")));
app.use("/uploads", express.static(path.join(rootPath, "uploads")));

// app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));

const randomString = (length) => {
  const characters = "abcdefghijklmnopqrstuvwxyz";
  let result = "";
  for (let i = 0; i < length; i++) {
    // pick a random letter from the list
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
};

//"multer" is a middleware that extracts file from the http req. It reads the raw HTTP request, finds the file part, and extracts it for you. You never parse the request yourself.

const storage = multer.diskStorage({
  destination: path.join(rootPath, "uploads"),
  filename: (req, file, cb) => {
    //The first argument of cb is the error. Passing null means "no error, everything is fine." The second argument is the actual result (the file name).
    if (!file.mimetype.startsWith("image/")) {
      // first argument is an error, so multer cancels the upload
      return cb(new Error("Only images are allowed"));
    }
    // no error, so null, then the name
    cb(null, randomString(10) + "-" + file.originalname);
  },
});

function fileFilter(req, file, cb) {
  if (["image/jpeg", "image/jpg", "image/png"].includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(null, false);
    // cb(new Error("Unsupported file Format"));
    //For a friendlier flow, you could instead use cb(null, false) in fileFilter. That silently skips the file, leaving req.file undefined, and you can check for that in your controller and re-render the form with a message.
  }
}

app.use(multer({ storage: storage, fileFilter }).single("photoUrl"));

const store = new MongoDBStore({
  uri: MONGO_URL,
  collection: "sessions",
});

// Answer Chrome DevTools' automatic request with "204 No Content" so it never reaches the logger
app.use("/.well-known", (req, res) => res.sendStatus(204));

app.use((req, res, next) => {
  // Prints a neat table with one row per value
  console.table({
    method: req.method,
    url: req.url,
    path: req.path,
    body: JSON.stringify(req.body),
    file: req.file ? req.file.originalname : "none",
  });

  next();
});

app.use(
  session({
    secret: "This-is-just-a-test=secret=string",
    resave: false,
    saveUninitialized: false,
    store: store,
    // cookie: { maxAge: 2 * 60 * 1000 },
  }),
);

app.use((req, res, next) => {
  res.locals.isLoggedIn = req.session.isLoggedIn;
  res.locals.role = req.session.user?.role;
  next();
});

const publicPaths = ["/home", "/login", "/signup"];

app.use((req, res, next) => {
  const isPublic = publicPaths.some(
    (p) => req.path === p || req.path.startsWith(p + "/"),
  );

  if (req.session.isLoggedIn || isPublic) {
    next();
  } else {
    res.redirect("/login");
  }
});

app.use(storeRouter);
app.use("/host", hostRouter);
app.use(authRouter);
app.use(notFoundRouter);

mongoose
  .connect(MONGO_URL)
  .then(() => {
    console.log("Connected to MongoDB via Mongoose");
    app.listen(3001, () => {
      console.log("Server is listning on port 3001");
    });
  })
  .catch((err) => {
    console.log(err);
  });
