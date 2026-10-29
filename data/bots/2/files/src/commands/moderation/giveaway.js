const { Client, Interaction, ApplicationCommandOptionType, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const ms = require('ms');

module.exports = {
  /**
   *
   * @param {Client} client
   * @param {Interaction} interaction
   */

  callback: async (client, interaction) => {
    const prize = interaction.options.get('prijs').value;
    const durationInput = interaction.options.get('duur').value;
    const duration = ms(durationInput); // Duur in ms
    const requiredRoleId = '1474946031090274315'; // Vervang dit met de rol-ID van "Moderator"

    // Controleer of de gebruiker de vereiste rol heeft
    if (!interaction.member.roles.cache.has(requiredRoleId)) {
      await interaction.reply({
        content: 'You do not have permission to use this command.',
        ephemeral: true,
      });
      return;
    }

    await interaction.deferReply();

    if (isNaN(duration) || duration < 5000 || duration > ms('60d')) {
      await interaction.editReply('Geef een geldige duur op tussen 5 seconden en 60 dagen.');
      return;
    }

    const endTime = Date.now() + duration;

    const embed = new EmbedBuilder()
      .setTitle('🎉 Giveaway! 🎉')
      .setDescription(`Klik op de 🎉 emoji om deel te nemen!\n\n**Prijs:** ${prize}\n**Eindigt:** <t:${Math.floor(endTime / 1000)}:R>`)
      .setFooter({ text: 'Succes voor alle deelnemers!' })
      .setColor(0x0099ff)
      .setTimestamp(new Date(endTime));

    const giveawayMessage = await interaction.editReply({
      embeds: [embed],
      fetchReply: true,
    });

    await giveawayMessage.react('🎉');

    setTimeout(async () => {
      const fetchedGiveawayMessage = await interaction.channel.messages.fetch(giveawayMessage.id);
      const users = await fetchedGiveawayMessage.reactions.cache.get('🎉').users.fetch();
      const participants = users.filter(user => !user.bot).map(user => user.id);

      if (participants.length === 0) {
        const noParticipantsEmbed = new EmbedBuilder()
          .setTitle('Geen Deelnemers')
          .setDescription('Er zijn geen deelnemers, dus er is geen winnaar.')
          .setColor(0xff0000)
          .setTimestamp();

        await interaction.followUp({ embeds: [noParticipantsEmbed] });
        return;
      }

      const winnerId = participants[Math.floor(Math.random() * participants.length)];
      const winner = await interaction.guild.members.fetch(winnerId);

      const resultEmbed = new EmbedBuilder()
        .setTitle('🎉 Giveaway Beëindigd! 🎉')
        .setDescription(`Gefeliciteerd ${winner}, je hebt **${prize}** gewonnen!`)
        .setColor(0x0099ff)
        .setTimestamp();

      await interaction.followUp({ embeds: [resultEmbed] });
    }, duration); // Wachttijd voordat de winnaar wordt aangekondigd
  },

  name: 'giveaway',
  description: 'Start a giveaway.',
  options: [
    {
      name: 'prijs',
      description: 'De prijs voor de giveaway.',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
    {
      name: 'duur',
      description: 'Hoe lang de giveaway moet duren (bijv. 1m, 2h, 1d, 1w, 1mo).',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
  ],
  permissionsRequired: [PermissionFlagsBits.SendMessages],
  botPermissions: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions],
};
