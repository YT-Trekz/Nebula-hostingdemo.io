const giveUserXp = require('../events/giveUserXp');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    await giveUserXp(client, message);
  },
};