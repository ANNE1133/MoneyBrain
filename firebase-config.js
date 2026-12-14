export const firebaseConfig = {
  apiKey: "AIzaSyDSToXWXYLiqbDrk7SkndgjBqgeTMoTDqk",
  authDomain: "moneybrain-e2f57.firebaseapp.com",
  projectId: "moneybrain-e2f57",
  appId: "1:937904944976:web:ce2250fb123d9d503ade55"
};

export const firebaseIsConfigured = Object.keys(firebaseConfig).every(function (key) {
  var value = firebaseConfig[key];
  return typeof value === "string" && value !== "" && value.indexOf("YOUR_FIREBASE_") === -1;
});

