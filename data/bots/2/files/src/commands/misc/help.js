module.exports = {
  name: 'help', // ⚠️ VERPLICHT
  description: 'Toont alle commands van de bot', // ⚠️ VERPLICHT
  options: [], // kan leeg zijn, optioneel

  callback: async (client, interaction) => {
    // je code hier
    await interaction.reply('**work in progress**');
  }
};
