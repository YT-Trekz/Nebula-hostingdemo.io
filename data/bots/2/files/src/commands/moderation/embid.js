const { Client, Interaction, ApplicationCommandOptionType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
  /**
   * @param {Client} client
   * @param {Interaction} interaction
   */
  callback: async (client, interaction) => {
    try {
      const allowedRoleId = '1474946031090274315';

      if (!interaction.member || !interaction.member.roles.cache.has(allowedRoleId)) {
        await interaction.reply({
          content: 'You do not have permission to use this command.',
          ephemeral: true,
        });
        return;
      }

      const title = interaction.options.getString('title') || 'Geen titel';
      const description = interaction.options.getString('description') || 'Geen beschrijving';
      let color = interaction.options.getString('color') || '#FF69B4';
      const thumbnail = interaction.options.getString('thumbnail');
      const banner = interaction.options.getString('banner');

      const colors = {
        Blauw: '#3498db',
        Groen: '#2ecc71',
        Rood: '#e74c3c',
        Oranje: '#e67e22',
        Paars: '#9b59b6',
        Roze: '#FF69B4',
        Geel: '#f1c40f',
        Grijs: '#95a5a6',
      };

      if (colors[color]) {
        color = colors[color];
      } else {
        color = '#3498db';
      }

      const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(description)
        .setColor(color)
        .setFooter({ text: 'Embed Systeem' })
        .setTimestamp();

      if (thumbnail) {
        embed.setThumbnail(thumbnail);
      }

      if (banner) {
        embed.setImage(banner);
      }

      await interaction.reply({ embeds: [embed] });
    } catch (error) {
      console.error('Error executing the embed command:', error);
      await interaction.reply({
        content: 'Er is een fout opgetreden bij het uitvoeren van dit commando.',
        ephemeral: true,
      });
    }
  },

  name: 'embed',
  description: 'Create and send a custom embed.',
  options: [
    {
      name: 'title',
      description: 'Titel van de embed.',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
    {
      name: 'description',
      description: 'Beschrijving van de embed.',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
    {
      name: 'color',
      description: 'Kleur van de embed (kies uit: Blauw, Groen, Rood, Oranje, Paars, Roze, Geel, Grijs).',
      type: ApplicationCommandOptionType.String,
      required: false,
    },
    {
      name: 'thumbnail',
      description: 'Thumbnail van de embed (https://).',
      type: ApplicationCommandOptionType.String,
      required: false,
    },
    {
      name: 'banner',
      description: 'Banner van de embed (https://).',
      type: ApplicationCommandOptionType.String,
      required: false,
    },
  ],
  permissionsRequired: [PermissionFlagsBits.SendMessages],
  botPermissions: [PermissionFlagsBits.SendMessages],
};
