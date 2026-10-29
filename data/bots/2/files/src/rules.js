require('dotenv').config();

const { Client, IntentsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle, time } = require('discord.js');

const client = new Client({
    intents: [
        IntentsBitField.Flags.Guilds,
        IntentsBitField.Flags.GuildMembers,
        IntentsBitField.Flags.GuildMessages,
        IntentsBitField.Flags.MessageContent,
    ],
});


// Regels van discord server in embed plaatsen
const rules = [
    `
\`\`\`
1. Respect each other: Treat others with respect, regardless of their background, gender, race, religion, or sexual orientation.\n
2. No hate speech: Do not use hate speech, insults, or discriminatory comments.\n
3. No spam: Avoid spamming messages, links, or images in channels.\n
4. No NSFW content: Do not post explicit, sexual, or violent content in the server.\n
5. No personal attacks: Do not attack others personally, even in discussions.\n
6. No illegal activities: Do not promote or discuss illegal activities, such as drug use, hacking, or piracy.\n
7. Use the appropriate channels: Post messages in the appropriate channels and respect the server's thematic structure.\n
8. No self-promotion: Promote yourself, your server, or other services without permission from the moderation team.\n
9. Follow Discord guidelines: Adhere to Discord's general guidelines and terms.\n
10. Moderators have the final say: Follow the moderators' instructions and respect their decisions."\n
\`\`\`
    `
];

client.on('ready', async () => {
    try {
        const channel = await client.channels.cache.get('1474533039777513714');
        if (!channel) return;
        const embed = {
            title: 'Rules Discord',
            description: rules.join('\n'),
            timestamp: new Date(),
            color: 0xFF69B4,
                image: {
                    url: 'https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png'
                },
                thumbnail: {
                    url: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png'
                },
                footer: {
                    text: 'Rules of the server',
                    icon_url: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png'
                }
        };
        await channel.send({ embeds: [embed] });


    } catch (error) {
        console.error('Fout bij het posten van de regels:', error);
    }

});

client.login(process.env.TOKEN);
