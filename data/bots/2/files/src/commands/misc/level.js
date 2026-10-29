const {
  Client,
  Interaction,
  ApplicationCommandOptionType,
  AttachmentBuilder,
} = require('discord.js');

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const calculateLevelXp = require('../../Models/calculateLevelXp');
const Level = require('../../Schemas/Level');

module.exports = {
  /**
   * @param {Client} client
   * @param {Interaction} interaction
   */
  callback: async (client, interaction) => {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'You can only run this command within a server.',
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    // Veilige user check
    const mentionedUser = interaction.options.getUser('target-user');
    const targetUserId = mentionedUser?.id || interaction.user.id;

    let targetMemberObj;
    try {
      targetMemberObj = await interaction.guild.members.fetch(targetUserId);
    } catch (err) {
      return interaction.editReply({
        content: "Kon deze gebruiker niet vinden in de server.",
        ephemeral: true,
      });
    }

    // Level ophalen of aanmaken
    let levelData = await Level.findOne({
      userId: targetUserId,
      guildId: interaction.guild.id,
    });

    if (!levelData) {
      levelData = await Level.create({
        userId: targetUserId,
        guildId: interaction.guild.id,
        xp: 0,
        level: 1,
      });
    }

    // Ranks berekenen
    let allLevels = await Level.find({ guildId: interaction.guild.id }).select(
      '-_id userId level xp'
    );

    allLevels.sort((a, b) => (a.level === b.level ? b.xp - a.xp : b.level - a.level));
    const currentRank = allLevels.findIndex((lvl) => lvl.userId === targetUserId) + 1;

    const requiredXP = calculateLevelXp(levelData.level);
    const progress = levelData.xp / requiredXP;

    // Canvas setup
    const canvas = createCanvas(900, 300);
    const ctx = canvas.getContext('2d');

    // Background
    const background = await loadImage('https://miro.medium.com/v2/0*UgTNSMt-ynAAsYlp.gif'); 
    ctx.drawImage(background, 0, 0, canvas.width, canvas.height);

    // Donkere overlay
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Avatar (rounded)
    const avatar = await loadImage(
      targetMemberObj.user.displayAvatarURL({ extension: 'png', size: 256 })
    );

    ctx.save();
    ctx.beginPath();
    ctx.arc(150, 150, 80, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, 70, 70, 160, 160);
    ctx.restore();

    // Neon outline
    ctx.save();
    ctx.beginPath();
    ctx.arc(150, 150, 80, 0, Math.PI * 2, true);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffffff'; // neon kleur
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 20;
    ctx.stroke();
    ctx.closePath();
    ctx.restore();

    // Username (zonder #)
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px Sans';
    ctx.fillText(`${targetMemberObj.user.username}`, 280, 120);

    // Rank & Level
    ctx.font = '28px Sans';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`Rank: #${currentRank}`, 280, 165);
    ctx.fillText(`Level: ${levelData.level}`, 450, 165);

    // XP Text
    ctx.font = '22px Sans';
    ctx.fillText(`XP: ${levelData.xp} / ${requiredXP}`, 280, 200);

    // Progress bar background
    ctx.fillStyle = '#334155';
    ctx.fillRect(280, 220, 500, 25);

    // Progress bar fill
    ctx.fillStyle = '#FFC300';
    ctx.fillRect(280, 220, 500 * progress, 25);

    const attachment = new AttachmentBuilder(canvas.toBuffer('image/png'), {
      name: 'rank.png',
    });

    interaction.editReply({ files: [attachment] });
  },

  name: 'level',
  description: "Shows your/another user's level.",
  options: [
    {
      name: 'target-user',
      description: 'The user whose level you want to see.',
      type: ApplicationCommandOptionType.User,
    },
  ],
};