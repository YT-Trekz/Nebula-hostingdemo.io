require('dotenv').config();

const { Client, IntentsBitField, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } = require('discord.js');

const client = new Client({
    intents: [
        IntentsBitField.Flags.Guilds,
        IntentsBitField.Flags.GuildMembers,
        IntentsBitField.Flags.GuildMessages,
        IntentsBitField.Flags.MessageContent,
    ],
});

const roles = [{
    id: '1474589030438928394', // Vervang dit met de daadwerkelijke rol-ID voor verificatie
    label: '✔️ Verify Me'
}];

client.on('ready', async () => {
    try {
        const channel = await client.channels.cache.get('1474533039777513714'); // Vervang dit met de daadwerkelijke kanaal-ID
        if (!channel) {
            console.log('Kanaal niet gevonden');
            return;
        }

        const row = new ActionRowBuilder();

        roles.forEach((role) => {
            row.addComponents(
                new ButtonBuilder().setCustomId(role.id).setLabel(role.label).setStyle(ButtonStyle.Secondary)
            );
        });

        const verificationEmbed = new EmbedBuilder()
            .setColor(0xFF69B4)
            .setTitle('Verification Required')
            .setDescription('if you have read the server rules and want to access the rest of the server, click the button below to verify yourself.')
            .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png') 
            .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
            .setFooter({ text: 'Verification System', iconURL: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png' })
            .setTimestamp();

        await channel.send({
            embeds: [verificationEmbed],
            components: [row],
        });

        console.log('Verificatiebericht succesvol verzonden.');
        process.exit();
    } catch (error) {
        console.log(error);
    }
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isButton()) return;

    const role = roles.find(r => r.id === interaction.customId);
    if (!role) return;

    const member = interaction.member;
    if (!member) {
        await interaction.reply({ content: 'Cannot find member.', ephemeral: true });
        return;
    }

    try {
        await member.roles.add(role.id);
        await interaction.reply({ content: `You are now verified and have the role: ${role.label}`, ephemeral: true });
    } catch (error) {
        console.log(error);
        await interaction.reply({ content: 'An error occurred while assigning the role.', ephemeral: true });
    }
});

client.login(process.env.TOKEN);
