(() => {
  "use strict";

  let callbacks = {};
  const username = "Local browser workspace";

  window.RebarUserAccount = {
    initialize(nextCallbacks) {
      callbacks = nextCallbacks || {};
    },
    loadUsers() {},
    getAuthenticatedUser() {
      return username;
    },
    getAuthenticatedRole() {
      return "admin";
    },
    findUserByUsername(value) {
      return value === username ? { role: "admin" } : null;
    },
    updateAuthenticatedUserDisplay() {
      const name = document.getElementById("logged-user-name");
      if (name) name.textContent = username;
      const manageUsers = document.getElementById("manage-users-button");
      if (manageUsers) manageUsers.hidden = true;
      const logout = document.getElementById("logout-button");
      if (logout) logout.hidden = true;
      const profile = document.getElementById("user-profile-menu");
      if (profile) profile.hidden = true;
      const accountMenu = document.getElementById("user-account-dropdown");
      if (accountMenu) accountMenu.hidden = true;
    },
    showLoginScreen(message = "") {
      if (!message) return;
      callbacks.showProjectSetup?.(message);
    }
  };
})();
