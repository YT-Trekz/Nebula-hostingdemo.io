const { ActivityType, EmbedBuilder } = require('discord.js');
const mongoose = require('mongoose');
const mongoURL = process.env.MONGODB_URI;
const cron = require('node-cron');

const status = [
    { name: 'Rsn ➥ Ojke', type: ActivityType.Playing },
    //{ name: 'In Development', type: ActivityType.Watching },
    { name: 'Twitch ➥ OjkeTV', type: ActivityType.Watching },
    { name: 'Youtube ➥ OjkeYT', type: ActivityType.Listening },
];

module.exports = {
    name: 'clientReady',
    once: true,
    async execute(client) {
        console.log(`✅ Bot is online! Logged in as ${client.user.tag}`);

        // Random status
        const randomStatus = status[Math.floor(Math.random() * status.length)];
        client.user.setActivity(randomStatus.name, { type: randomStatus.type });

        // Verander elke 10 seconden
        setInterval(() => {
            const newStatus = status[Math.floor(Math.random() * status.length)];
            client.user.setActivity(newStatus.name, { type: newStatus.type });
        }, 20 * 1000);

        // MongoDB connectie
        if (!mongoURL) {
            console.log("⚠️ No MongoDB URI found.");
        } else {
            try {
                mongoose.set('strictQuery', false);
                await mongoose.connect(mongoURL);
                console.log("✅ Connected to MongoDB");
            } catch (err) {
                console.error("❌ MongoDB connection failed:", err);
            }
        }

        // DAILY TRAVELLING MERCHANT POST
        cron.schedule('5 0 * * *', async () => {
            try {
                console.log("🛒 Posting daily Travelling Merchant stock...");

                const channel = await client.channels.fetch('1477335822985461881');
                if (!channel) return;

                const fetch = (await import('node-fetch')).default;

                const apiUrl =
                    'https://runescape.wiki/api.php?format=json&action=parse&prop=text&disablelimitreport=1&text={{Travelling%20Merchant/api}}';

                const response = await fetch(apiUrl, {
                    headers: {
                        'User-Agent': 'DiscordMerchantBot/1.0 (yt-trekz)',
                    },
                });

                const data = await response.json();
                const html = data.parse.text['*'];

                const regex = /<span class="name">(.*?)<\/span>.*?<span class="cost">(.*?)<\/span>.*?<span class="use">(.*?)<\/span>/gs;

                const embed = new EmbedBuilder()
                    .setTitle('Travelling Merchant Stock Today')
                    .setURL('https://runescape.wiki/Travelling_Merchant')
                    .setColor(0xFF69B4)
                    .setImage('https://image2url.com/r2/default/images/1771704351927-615bbf55-248e-47f3-9bfc-fab405730539.png')
                    .setThumbnail('https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png')
                    .setFooter({ text: 'RS3 Merchant System', iconURL: 'https://image2url.com/r2/default/images/1771721618470-aa5c734e-e74c-4af4-89e8-eb62744b1cca.png' })
                    .setTimestamp();

                let match;

                while ((match = regex.exec(html)) !== null) {
                    const name = match[1].replace(/<[^>]*>/g, '').trim();
                    const cost = match[2].replace(/<[^>]*>/g, '').trim();
                    const use = match[3].replace(/<[^>]*>/g, '').trim();

                    embed.addFields({
                        name: `${name}`,
                        value: `💰 Price: ${cost} GP\n📝 Info: ${use}`,
                        inline: false,
                    });
                }

                await channel.send({ embeds: [embed] });

                console.log("✅ Merchant stock posted.");
            } catch (error) {
                console.error("❌ Daily Merchant Error:", error);
            }
        }, {
            timezone: "UTC" // RuneScape tijd
        });

        console.log("⏰ Daily merchant scheduler loaded (00:05 UTC).");










    },
};