// A starting point for a life-sim add-on. Copy this file, rename it, then import it in
// src/sim/index.js and add it to the list. (This file itself isn't loaded.)
import { definePlugin } from '../plugins.js';

export default definePlugin({
  name: 'example',

  setup(game) {
    // e.g. a button in the top bar and a small panel over the studio
    this.panel = document.createElement('div');
    this.panel.className = 'addon-card';
    this.panel.textContent = 'Hello from an add-on';
    game.ui.overlay(this.panel);
    game.ui.button('Hello', () => { this.panel.hidden = !this.panel.hidden; });
    game.events.on('outfit', look => { this.panel.textContent = `Wearing ${look.bottom.style}`; });
  },

  step(dt, game) {
    // runs 60 times a second: timers, needs going down, and so on
  },

  frame(dt, game) {
    // runs once per drawn frame: update anything you show
  },
});
