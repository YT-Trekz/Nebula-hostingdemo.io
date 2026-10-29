const {
  Client,
  Interaction,
  ApplicationCommandOptionType,
  EmbedBuilder,
  PermissionFlagsBits,
} = require('discord.js');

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

    const allowedChannelId = '1474848520052936827'; // <-- Vervang dit door het ID van jouw kanaal

    if (interaction.channelId !== allowedChannelId) {
      return interaction.reply({ content: 'You can only use this command in the rs3 price checker channel.', ephemeral: true });
    }

    const itemName = interaction.options.getString('item').toLowerCase();
    
    if (!itemName) {
      return interaction.reply({ content: 'You must specify an item.', ephemeral: true });
    }

    try {
      // Dynamically import node-fetch
      const fetch = (await import('node-fetch')).default;

      const response = await fetch(`https://runescape.wiki/?title=Module:GEPrices/data.json&action=raw&ctype=application%2Fjson`);
      if (!response.ok) {
        throw new Error(`Failed to fetch item data: ${response.statusText}`);
      }

      const data = await response.json();

      // Log the fetched data to inspect its structure
      //console.log(data);
      console.log("rs3 price data fetched successfully.");
      // Attempt to find the item in the data
      let matchedItem = null;
      let matchedPrice = null;
      for (const key in data) {
        if (key.toLowerCase() === itemName) {
          matchedItem = key;
          matchedPrice = data[key];
          break;
        }
      }

      if (!matchedItem) {
        return interaction.reply({ content: `No price data found for "${itemName}". Check your spelling or try the full item name.`, ephemeral: true });
      }

      const formattedPrice = formatNumber(matchedPrice);

      const embed = new EmbedBuilder()
        .setTitle(`Price information for \`${matchedItem}\``)
        .setColor(0xFF69B4)
        .addFields({ name: 'Grand Exchange Price', value: `${formattedPrice} coins` })
        .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png') 
        .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
        .setFooter({ text: 'RS3 Price Checker System', iconURL: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png' })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });

    } catch (error) {
      console.error('RS3 price error:', error);
      await interaction.reply({ content: 'An error occurred while fetching price data.', ephemeral: true });
    }
  },

  name: 'price',
  description: 'Shows the Grand Exchange price of an item (RS3).',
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
