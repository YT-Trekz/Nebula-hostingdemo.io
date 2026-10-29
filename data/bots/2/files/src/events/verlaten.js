module.exports = {
    name: 'guildMemberRemove',
    async execute(member, client) {
        const guild = member.guild;
        const memberCount = guild.memberCount;
        const channelId = '1246923988844675233'; // ID van het kanaal voor afscheid
        const channel = guild.channels.cache.get(channelId);

        if (!channel) return;

        const farewellEmbed = {
            title: `Vaarwel, ${member.user.username}! 😢`,
            description: `Er is nu nog ${memberCount} lid over op deze server.`,
            color: 0xff0000, // Rode kleur
            thumbnail: {
                url: member.user.displayAvatarURL({ dynamic: true, size: 4096 })
            },
            footer: {
                text: `© ${guild.name}`, // Voeg de servernaam toe aan de footer
                icon_url: guild.iconURL({ dynamic: true, size: 4096 }) // Voeg het serverpictogram toe aan de footer
            },
            timestamp: new Date() // Voeg een tijdstempel toe
        };

        channel.send({ embeds: [farewellEmbed] });
    },
};

