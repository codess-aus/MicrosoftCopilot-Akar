// Material renders the search panel as a dialog without an accessible name.
// Give it one so screen readers announce "Search".
document.querySelector(".md-search")?.setAttribute("aria-label", "Search");
