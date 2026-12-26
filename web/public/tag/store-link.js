// Points the App Store link at the visitor's country. A file, because the site only runs its own script files.
(function() {
  var countries = {"pointfinder.pt":"pt","pointfinder.ch":"ch"};
  var c = countries[location.hostname.toLowerCase()];
  if (c) {
    var el = document.getElementById("ios-store-link");
    if (el) el.href = "https://apps.apple.com/" + c + "/app/pointfinder/id6759060734";
  }
})();
