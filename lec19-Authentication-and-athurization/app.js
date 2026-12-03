//core Modules
const path = require("path");
// const cookieParser = require("cookie-parser");

//External modules
const express = require("express");
const session = require("express-session");
const MongoDBStore = require("connect-mongodb-session")(session);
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
// app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));

const store = new MongoDBStore({
  uri: MONGO_URL,
  collection: "sessions",
});

app.use((req, res, next) => {
  console.log(req.url, req.method);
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

// Reloading the user here made req.session.user a Mongoose document so
// .populate() could be called on it. Favourites now load the user in the
// controller, and User was never required in this file.
// app.use((req, res, next) => {
//   if (!req.session.user) {
//     return next();
//   }
//   User.findById(req.session.user._id)
//     .then((user) => {
//       if (!user) {
//         return next();
//       }
//       req.session.user = user;
//       next();
//     })
//     .catch((err) => next(err));
// });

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
