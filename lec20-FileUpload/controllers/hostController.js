// const Favourite = require("../Models/favourite");
const Home = require("../Models/home");
const { addedHomes } = require("../Models/home");
const fs = require("fs");
const path = require("path");
const rootPath = require("../utils/rootPathUtil");
const { deletePhoto } = require("../utils/uploadUtil");

exports.getAddHome = (req, res, next) => {
  res.render("host/edit-home", {
    title: "Add Home",
    currentPage: "addHome",
    editing: false,
  });
};

exports.getHostHomeList = (req, res, next) => {
  Home.find().then((homes) => {
    res.render("host/host-home-list", {
      addedHomes: homes,
      title: "BNB HOME",
      currentPage: "host-home-list",
    });
  });
};

exports.postDeleteHome = async (req, res) => {
  const homeId = req.params.homeId;

  try {
    const deletedHome = await Home.findOneAndDelete({ _id: homeId });
    console.log(
      "Home.findByIdAndDelete(homeId) is called from postDeleteHome in authController.js",
    );

    console.log(`Home deleted with id ${homeId}`);
  } catch (err) {
    console.log(`Error while deleting home ${homeId}:`, err);
  }
  res.redirect("/host/host-home-list");
};

exports.postAddHome = (req, res, next) => {
  if (!req.file) {
    return res.status(402).send("<h1>No file uploaded<h1/>");
  }
  console.log("req.file from postAddHome", req.file);
  // CHANGED: photoUrl removed from req.body, because a file is not in req.body
  const { name, price, location, rating, description } = req.body;
  // ADDED: the URL the browser will use. Leading "/" is important so it works from any page
  const photoUrl = "/uploads/" + req.file.filename;
  const home = new Home({
    name,
    price,
    location,
    rating,
    photoUrl, // now holds "/uploads/abcdefghij-photo.jpg"
    description,
  });
  home.save();

  res.render("host/homeAdded", {
    addedHome: req.body,
    title: "Home Added",
    currentPage: "homeAdded",
  });
  console.log(req.body);
  console.log(addedHomes);
};

// const deleteOldPhoto = (photoUrl) => {
//   // only touch our own uploads, never external URLs from older homes
//   if (!photoUrl || !photoUrl.startsWith("/uploads/")) return;
//   fs.unlink(path.join(rootPath, photoUrl), (err) => {
//     if (err) console.log("Could not delete old photo:", err.message);
//   });
// };

exports.postEditHome = (req, res, next) => {
  // CHANGED: photoUrl removed from req.body
  const { id, name, price, location, rating, description, removePhoto } =
    req.body;
  Home.findById(id)
    .then((home) => {
      home.name = name;
      home.price = price;
      home.location = location;
      home.rating = rating;
      // ADDED: only replace the photo if a new file was uploaded, otherwise keep the old one
      if (req.file) {
        deletePhoto(home.photoUrl);
        home.photoUrl = "/uploads/" + req.file.filename;
      } else if (removePhoto === "on") {
        deletePhoto(home.photoUrl);
        home.photoUrl = "";
      }
      home.description = description;
      return home.save();
    })
    .then(() => {
      res.redirect("/host/host-home-list");
    })
    .catch((err) => {
      console.log("Error while updating Home", err);
    });
};

exports.getEditHome = (req, res, next) => {
  const homeId = req.params.homeId;
  const editing = req.query.editing === "true";
  console.log(homeId, editing);

  Home.findById(homeId).then((home) => {
    if (!home) {
      console.log("Home not found for editing");
      return res.redirect("host/host-home=list");
    }

    res.render("host/edit-home", {
      editing: editing,
      home: home,
      title: "Edit Home",
      currentPage: "edit-home",
    });
    console.log(req.body);
    console.log(addedHomes);
  });
};

// exports.postDeleteHome = async (req, res, next) => {
//   const homeId = req.params.homeId;

//   try {
//     await Home.findByIdAndDelete(homeId);
//   } catch (error) {
//     console.log("Error while deleting home:", error);
//     return res.redirect("/host/host-home-list");
//   }

//   try {
//     await Favourite.removeFromFavoritesById(homeId);
//   } catch (error) {
//     console.log("Error while removing home from favourites:", error);
//     return res.redirect("/host/host-home-list");
//   }

//   res.redirect("/host/host-home-list");
// };

// exports.postDeleteHome = (req, res, next) => {
//   const homeId = req.params.homeId;
//   Home.findByIdAndDelete(homeId)
//     .then(() => {
//       Favourite.findOneAndDelete({ homeId }).then((err) => {
//         if (err) {
//           console.log("Error While removing from favourites", err);
//         }
//         res.redirect("/host/host-home-list");
//       });
//     })
//     .catch((error) => {
//       console.log("Error while deleting: ", error);
//       res.redirect("/host/host-home-list");
//     });
// };

// exports.addedHomes = addedHomes;
