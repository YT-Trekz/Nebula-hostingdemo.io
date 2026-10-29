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

const roles = [
    { id: '1474583794693705808', label: 'Rs3' },
    { id: '1474583923148193942', label: 'Osrs' },
];

client.on('ready', async () => {
    try {
        const channel = await client.channels.cache.get('1474624436660342794'); // Replace this with the actual channel ID
        if (!channel) {
            console.log('Channel not found');
            return;
        }

        const row = new ActionRowBuilder();
        roles.forEach(role => {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId(role.id)
                    .setLabel(role.label)
                    .setStyle(ButtonStyle.Secondary)
            );
        });

        const rulesEmbed = new EmbedBuilder()
            .setColor(0xFF69B4)
            .setTitle('Ojke Rs3 Roles')
            .setDescription(`
Choose one of the following roles that best suits you:

**Available Roles**
- **Rs3**
- **Osrs**
- **Soon More**

Click the button corresponding to the role you want to choose. You can select more than one role if needed.
            `)
            .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png')
            .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
            .setFooter({ text: 'Discord Roles System' })
            .setTimestamp();

        await channel.send({
            embeds: [rulesEmbed],
            components: [row],
        });

        console.log('Roles message sent successfully.');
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
        await interaction.reply({ content: `You have accepted the role: ${role.label}`, ephemeral: true });
    } catch (error) {
        console.log(error);
        await interaction.reply({ content: 'An error occurred while assigning the role.', ephemeral: true });
    }
});

client.login(process.env.TOKEN);