//////MadeByLommel\\\\\\
require('dotenv').config(); 
const { 
  Client, 
  IntentsBitField, 
  ActionRowBuilder, 
  ButtonBuilder, 
  ButtonStyle, 
  EmbedBuilder, 
  PermissionsBitField, 
  ChannelType 
} = require('discord.js');

const fs = require('fs'); 
const path = require('path');

// ================= BOT INITIALISATIE =================
const client = new Client({
  intents: [
    IntentsBitField.Flags.Guilds,
    IntentsBitField.Flags.GuildMembers,
    IntentsBitField.Flags.GuildMessages,
    IntentsBitField.Flags.MessageContent,
  ],
});

// ================= COMMANDS =================
client.commands = new Map(); // MOET HIER VOOR het laden van commands

function loadCommands(dir) {
  const files = fs.readdirSync(dir);

  for (const file of files) {
    const fullPath = path.join(dir, file);
    const stat = fs.lstatSync(fullPath);

    if (stat.isDirectory()) {
      loadCommands(fullPath); // recursief subfolders lezen
    } else if (file.endsWith('.js')) {
      const command = require(fullPath);
      if (!command.name || !command.callback) {
        console.log("❌ Ongeldig command bestand:", fullPath);
        continue;
      }
      client.commands.set(command.name, command);
      console.log(`✅ Loaded command: ${command.name}`);
    }
  }
}


// Run command loader
loadCommands(path.join(__dirname, 'src', 'commands'));

// ================= EVENTS =================
const eventsPath = path.join(__dirname, 'src/events');
fs.readdirSync(eventsPath)
  .filter(file => file.endsWith('.js'))
  .forEach(file => {
    const event = require(path.join(eventsPath, file));
    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args, client));
    } else {
      client.on(event.name, (...args) => event.execute(...args, client));
    }
});

// ================= ANTI-SCHELD =================
const triggerWords = [
  'kut','kanker','slet','hoer','tyfus','mongool','neger','homo','faggot',
  'shit','cunt','bitch','asshole','dickhead'
];

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;

  const content = message.content.toLowerCase();
  if (triggerWords.some(word => content.includes(word))) {
    await message.reply('Do not use inappropriate language!');
  }
});

// ================= INTERACTIONS (ALLES IN 1) =================
client.on('interactionCreate', async (interaction) => {

  // ================= BUTTONS =================
  if (interaction.isButton()) {
    try {

      // ===== OPEN TICKET =====
      if (interaction.customId === "open_ticket") {
        if (interaction.replied || interaction.deferred) return;

        await interaction.deferReply({ flags: 64 });

        // Zoek of er al een kanaal is waar de User ID in de naam staat
        const existing = interaction.guild.channels.cache.find(
          c => c.name === `ticket-${interaction.user.id}`
        );

        if (existing) {
          return interaction.editReply({
            content: `You already have an open ticket: ${existing}`
          });
        }

        const channel = await interaction.guild.channels.create({
          // Gebruik ID in de naam voor 100% zekerheid
          name: `ticket-${interaction.user.id}`, 
          type: ChannelType.GuildText,
          permissionOverwrites: [
            {
              id: interaction.guild.id,
              deny: [PermissionsBitField.Flags.ViewChannel],
            },
            {
              id: interaction.user.id,
              allow: [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.AttachFiles,
                PermissionsBitField.Flags.ReadMessageHistory
              ],
            }
          ],
        });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("close_ticket")
            .setLabel("Close Ticket")
            .setStyle(ButtonStyle.Danger)
            .setEmoji("🔒")
        );

        const embedtick = new EmbedBuilder()
          .setColor(0xFF69B4)
          .setTitle('Ticket Created')
          .setDescription(`Hallo ${interaction.user}, Support is on the way!`)
          .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png') 
          .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
          .setFooter({ text: 'Ticket Systeem', iconURL: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png' })
          .setTimestamp();

        await channel.send({
          embeds: [embedtick],
          components: [row],
        });

        return interaction.editReply({
          content: `Ticket created: ${channel}`
        });
      }

      // ===== CLOSE TICKET =====
      if (interaction.customId === "close_ticket") {
        await interaction.reply({
          content: "🔒 Ticket closes in 5 seconds...",
          flags: 64
        });

        setTimeout(() => {
          interaction.channel.delete().catch(() => null);
        }, 5000);

        return;
      }

      // ===== ROLE BUTTON =====
      if (interaction.replied || interaction.deferred) return;

      await interaction.deferReply({ flags: 64 });

      const role = interaction.guild.roles.cache.get(interaction.customId);

      if (!role) {
        return interaction.editReply("Role not found");
      }

      const hasRole = interaction.member.roles.cache.has(role.id);

      if (hasRole) {
        await interaction.member.roles.remove(role);
        return interaction.editReply(`Role removed: ${role}`);
      } else {
        await interaction.member.roles.add(role);
        return interaction.editReply(`Role added: ${role}`);
      }

    } catch (err) {
      console.error("Button error:", err);
    }

    return;
  }

  // ================= SLASH COMMANDS =================
  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) return;

    try {
      await command.callback(client, interaction);
    } catch (err) {
      console.error("Command error:", err);

      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: "Something went wrong!",
          flags: 64
        });
      }
    }
  }

});

// ================= BOT LOGIN =================
client.login(process.env.TOKEN);

