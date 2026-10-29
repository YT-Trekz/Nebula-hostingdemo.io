require('dotenv').config();

const { Client, IntentsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder} = require('discord.js');

const client = new Client({
  intents: [
    IntentsBitField.Flags.Guilds,
    IntentsBitField.Flags.GuildMembers,
    IntentsBitField.Flags.GuildMessages,
    IntentsBitField.Flags.GuildPresences,
    IntentsBitField.Flags.MessageContent,
  ],
});

client.on('ready', async () => {
    try {
        const channel = await client.channels.cache.get('1486708438837891273'); // Vervang dit met de daadwerkelijke kanaal-ID
        if (!channel) {
            console.log('Kanaal niet gevonden');
            return;
        }

        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('open_ticket')
                    .setLabel('Create a Ticket')
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji("📩")
            );

        const ticketEmbed = new EmbedBuilder()
            .setColor(0xFF69B4)
            .setTitle('Support Ticket')
            .setDescription('Need help? Open a ticket!')
            .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png') 
            .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
            .setFooter({ text: 'Ticket Systeem', iconURL: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png' })
            .setTimestamp();

        await channel.send({
            embeds: [ticketEmbed],
            components: [row],
        });

        console.log('Ticketbericht succesvol verzonden.');
        process.exit();
    } catch (error) {
        console.log(error);
    }
});












client.login(process.env.TOKEN);