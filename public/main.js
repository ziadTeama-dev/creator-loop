/**
 * Frontend composition root.
 *
 * The feature scripts remain separate modules but share a small public bridge
 * on window while the vanilla-JS UI is being migrated incrementally.
 * Load campaigns and workspace UI before auth restores the current session.
 */
import "./campaigns.js";
import "./app.js";
import "./gmailConnection.js";
import "./auth.js";
