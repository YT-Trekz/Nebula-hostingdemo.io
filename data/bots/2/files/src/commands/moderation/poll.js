const { Client, Interaction, ApplicationCommandOptionType, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const ms = require('ms');

module.exports = {
  /**
   *
   * @param {Client} client
   * @param {Interaction} interaction
   */

  callback: async (client, interaction) => {
    const question = interaction.options.get('vraag').value;
    const duration = ms(interaction.options.get('duur').value); // Duur in ms
    const useEmbed = interaction.options.get('embed')?.value || false; // Embed optie
    const requiredRoleId = '1474946031090274315'; // Vervang dit met de rol-ID van "Moderator"

    // Controleer of de gebruiker de vereiste rol heeft
    if (!interaction.member.roles.cache.has(requiredRoleId)) {
      await interaction.reply({
        content: 'Je hebt geen toestemming om dit commando te gebruiken.',
        ephemeral: true,
      });
      return;
    }

    await interaction.deferReply();

    if (isNaN(duration) || duration < 5000 || duration > 2.419e9) {
      await interaction.editReply('Geef een geldige duur op tussen 5 seconden en 28 dagen.');
      return;
    }

    let pollMessage;
    if (useEmbed) {
      const embed = new EmbedBuilder()
        //.setTitle('Poll')
        .setDescription(`**${question}**`)
        .setColor(0x00AE86);

      pollMessage = await interaction.editReply({
        embeds: [embed],
        fetchReply: true,
      });
    } else {
      pollMessage = await interaction.editReply({
        content: `**${question}**`,
        fetchReply: true,
      });
    }

    await pollMessage.react('👍');
    await pollMessage.react('👎');

    setTimeout(async () => {
      const fetchedPollMessage = await interaction.channel.messages.fetch(pollMessage.id);
      const upvotes = fetchedPollMessage.reactions.cache.get('👍')?.count - 1 || 0; // Aftrekken van de eigen reactie van de bot
      const downvotes = fetchedPollMessage.reactions.cache.get('👎')?.count - 1 || 0;

      const resultDescription = `Poll Resultaten:\n👍: ${upvotes} stemmen\n👎: ${downvotes} stemmen`;

      await interaction.followUp(resultDescription);
    }, duration); // Wachttijd voordat de resultaten worden gepost
  },

  name: 'poll',
  description: 'Maak een poll aan.',
  options: [
    {
      name: 'vraag',
      description: 'De vraag voor de poll.',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
    {
      name: 'duur',
      description: 'Hoe lang de poll moet blijven staan (bijv. 1m, 2h, 1d).',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
    {
      name: 'embed',
      description: 'Gebruik een embed voor de poll.',
      type: ApplicationCommandOptionType.Boolean,
      required: false,
    },
  ],
  permissionsRequired: [PermissionFlagsBits.SendMessages],
  botPermissions: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions],
};
