const {
  Client,
  Interaction,
  ApplicationCommandOptionType,
  EmbedBuilder,
  PermissionFlagsBits,
} = require('discord.js');
//1474871971106787582
// Helper function to format numbers
function formatNumber(num) {
  if (num >= 1_000_000_000) {
    return (num / 1_000_000_000).toFixed(1) + 'B';
  }
  if (num >= 1_000_000) {
    return (num / 1_000_000).toFixed(1) + 'M';
  }
  if (num >= 1_000) {
    return (num / 1_000).toFixed(1) + 'K';
  }
  return num.toString();
}

module.exports = {
  /**
   * @param {Client} client
   * @param {Interaction} interaction
   */
  callback: async (client, interaction) => {

    const allowedChannelId = '1474848669617488064'; 

    if (interaction.channelId !== allowedChannelId) {
      return interaction.reply({ content: 'You can only use this command in the osrs price checker channel.', ephemeral: true });
    }

    const userInput = interaction.options.getString('item').toLowerCase();
    
    // Altijd eerst deferren bij API requests om "Interaction Failed" te voorkomen
    await interaction.deferReply();

    try {
      // Dynamically import node-fetch
      const fetch = (await import('node-fetch')).default;

      // Belangrijk: User-Agent toevoegen om blokkades door de Wiki te voorkomen
      const response = await fetch(`https://oldschool.runescape.wiki/w/Module:GEPrices/data.json?action=raw&ctype=application%2Fjson`, {
        headers: {
          'User-Agent': 'DiscordOSRSPriceBot/1.0 (Community Bot)'
        }
      });

      if (!response.ok) {
        throw new Error(`Wiki API error: ${response.statusText}`);
      }

      const data = await response.json();
      console.log("OSRS price data fetched successfully.");

      let matchedItem = null;
      let matchedPrice = null;

      // Verbeterde zoekmethode die hoofdletters negeert
      for (const itemNameInData in data) {
        if (itemNameInData.toLowerCase() === userInput) {
          matchedItem = itemNameInData;
          matchedPrice = data[itemNameInData];
          break;
        }
      }

      if (!matchedItem) {
        return interaction.editReply({ content: `No price data found for "${userInput}". Check your spelling or try the full item name.`, ephemeral: true });
      }

      const formattedPrice = formatNumber(matchedPrice);

      const embed = new EmbedBuilder()
        .setTitle(`Price information for \`${matchedItem}\``)
        .setColor(0xFF69B4)
        .addFields({ name: 'Grand Exchange', value: `${formattedPrice} coins` })
        .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png')
        .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
        .setFooter({ text: 'OSRS Price Checker System', iconURL: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png' })
        .setTimestamp();
        
      await interaction.editReply({ embeds: [embed] });

    } catch (error) {
      console.error('OSRS price error:', error);
      await interaction.editReply({ content: 'An error occurred while fetching price data.', ephemeral: true });
    }
  },

  name: 'osrsprice',
  description: 'Shows the Grand Exchange price of an item (OSRS).',
  options: [
    {
      name: 'item',
      description: 'The item for which you want to know the price.',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
  ],
  permissionsRequired: [PermissionFlagsBits.SendMessages],
  botPermissions: [PermissionFlagsBits.SendMessages],
};