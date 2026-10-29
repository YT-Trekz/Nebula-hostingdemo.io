const { Client, Message } = require('discord.js');
const calculateLevelXp = require('../Models/calculateLevelXp');
const Level = require('../Schemas/Level');

const cooldowns = new Set();

function getRandomXp(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * @param {Client} client
 * @param {Message} message
 */
module.exports = async (client, message) => {
  if (!message.inGuild() || message.author.bot) return;
  if (cooldowns.has(message.author.id)) return;

  const xpToGive = getRandomXp(5, 15);

  const query = {
    userId: message.author.id,
    guildId: message.guild.id,
  };

  try {
    let level = await Level.findOne(query);

    if (!level) {
      level = new Level({
        ...query,
        xp: 0,
        level: 1, // start bij level 1 (aanrader)
      });
    }

    level.xp += xpToGive;

    let leveledUp = false;

    while (level.xp >= calculateLevelXp(level.level)) {
      level.xp -= calculateLevelXp(level.level);
      level.level++;
      leveledUp = true;
    }

    await level.save();

    if (leveledUp) {
      message.channel.send(
        `${message.member} you have been leveled up to **level ${level.level}**!`
      );
    }

    cooldowns.add(message.author.id);
    setTimeout(() => cooldowns.delete(message.author.id), 60000);

  } catch (error) {
    console.log(`Error xp geven: ${error}`);
  }
};
 