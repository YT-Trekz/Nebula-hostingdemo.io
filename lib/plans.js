"use strict";

const MB = 1024 * 1024;

const PLANS = {
  free: { id: "free", name: "Gratis", priceLabel: "€0", maxBots: 1, maxRunning: 1, storageBytes: 20 * MB },
  starter: { id: "starter", name: "Starter", priceLabel: "€4,99 / maand", maxBots: 3, maxRunning: 3, storageBytes: 100 * MB },
  pro: { id: "pro", name: "Pro", priceLabel: "€12,99 / maand", maxBots: 10, maxRunning: 10, storageBytes: 500 * MB }
};

const RUNTIMES = ["Python 3", "Node.js"];

module.exports = { MB, PLANS, RUNTIMES };
