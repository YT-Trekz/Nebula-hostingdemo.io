const { createCanvas, loadImage } = require('canvas');
const { AttachmentBuilder } = require('discord.js');

module.exports = {
    name: 'guildMemberAdd',
    async execute(member, client) {
        const guild = member.guild;
        const memberCount = guild.memberCount;
        const channelId = '1474577149439770789';
        const channel = guild.channels.cache.get(channelId);

        if (!channel) return;

        // Canvas maken
        const canvas = createCanvas(1000, 350);
        const ctx = canvas.getContext('2d');

        // 🔥 Roze neon achtergrond (vervang eventueel met eigen URL)
        const background = await loadImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png');
        ctx.drawImage(background, 0, 0, canvas.width, canvas.height);

        // Donkere overlay voor betere leesbaarheid
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Avatar laden
        const avatar = await loadImage(
            member.user.displayAvatarURL({ extension: 'png', size: 256 })
        );

        const avatarSize = 180;
        const avatarX = canvas.width / 2 - avatarSize / 2;
        const avatarY = 30;
        // ===== POSITIES =====
        const centerX = canvas.width / 2;
        const avatarBottom = avatarY + avatarSize;

        // Meer ruimte onder avatar
        const usernameY = avatarBottom + 70;
        const welcomeY = usernameY + 55;
        const memberY = welcomeY + 45;

        // Avatar rond maken
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatar, avatarX, avatarY, avatarSize, avatarSize);
        ctx.restore();

        // Neon rand rond avatar
        ctx.beginPath();
        ctx.arc(canvas.width / 2, avatarY + avatarSize / 2, avatarSize / 2 + 6, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 8;
        ctx.shadowColor = '#000000';
        ctx.shadowBlur = 20;
        ctx.stroke();

        // ===== USERNAME AUTO RESIZE =====
        let fontSize = 55;
        ctx.font = `bold ${fontSize}px sans-serif`;

        while (ctx.measureText(member.user.username).width > 800) {
            fontSize -= 2;
            ctx.font = `bold ${fontSize}px sans-serif`;
        }

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.shadowColor = '#000000';
        ctx.shadowBlur = 20;
        ctx.fillText(member.user.username, centerX, usernameY);

        // ===== WELCOME TEKST =====
        ctx.font = '38px sans-serif';
        ctx.shadowBlur = 0;
        ctx.fillText(`Welcome to ${guild.name}`, centerX, welcomeY);

        // ===== MEMBER COUNT =====
        ctx.font = '26px sans-serif';
        ctx.fillStyle = '#dddddd';
        ctx.fillText(`Member #${memberCount}`, centerX, memberY);

        // Bestand maken
        const attachment = new AttachmentBuilder(canvas.toBuffer(), {
            name: 'welcome.png'
        });

        channel.send({ files: [attachment] });
    },
};