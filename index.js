const { Telegraf, Markup } = require('telegraf');
const axios = require('axios');
const cheerio = require('cheerio');
const QRCode = require('qrcode');
const { createCanvas, loadImage } = require('canvas');
const gTTS = require('gtts');
const { exec } = require('yt-dlp-exec');
const { v4: uuidv4 } = require('uuid');
const moment = require('moment');
require('dotenv').config();

// تهيئة البوت
const bot = new Telegraf(process.env.BOT_TOKEN);

// متغيرات التخزين
const userSessions = new Map();
const tempFiles = new Set();
const mainMenuMessages = new Map();

// User Agents عشوائية
const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 14_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Mobile Safari/537.36'
];

// الفئة الأساسية للخدمات
class SocialMediaService {
    constructor() {
        this.services = {
            'IG': { 
                text: '📥 ارسل اسم المستخدم انستاجرام لا اضهار معلوماته', 
                handler: this.handleInstagram.bind(this) 
            },
            'Tw': { 
                text: '📥 ارسل اسم المستخدم تويتر X لااضهار معلوماته', 
                handler: this.handleTwitter.bind(this) 
            },
            'Sn': { 
                text: '📥 ارسل اسم المستخدم سناب شات لااضهار معلوماته', 
                handler: this.handleSnapchat.bind(this) 
            },
            'YT': { 
                text: '📥 ارسل اسم المستخدم يوتيوب لااضهار معلوماته', 
                handler: this.handleYouTube.bind(this) 
            },
            'Tele': { 
                text: '📥 ارسل اسم المستخدم الذي تريد تبحث عليه في التيليجرام', 
                handler: this.handleTelegram.bind(this) 
            }
        };
    }

    getRandomUserAgent() {
        return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
    }

    extractCreationDate(text) {
        try {
            const dateFormats = [
                /\d{4}-\d{2}-\d{2}/,
                /\d{2}\/\d{2}\/\d{4}/,
                /\d{4}\/\d{2}\/\d{2}/
            ];

            for (const format of dateFormats) {
                const match = text.match(format);
                if (match) {
                    return match[0];
                }
            }
            return "غير متوفر";
        } catch (error) {
            return "غير متوفر";
        }
    }

    async downloadImage(url, filename) {
        try {
            const response = await axios({
                method: 'GET',
                url: url,
                responseType: 'arraybuffer',
                headers: {
                    'User-Agent': this.getRandomUserAgent()
                },
                timeout: 15000
            });

            return Buffer.from(response.data);
        } catch (error) {
            console.error('Error downloading image:', error.message);
            return null;
        }
    }

    formatNumber(num) {
        if (typeof num === 'number') {
            return num.toLocaleString('en-US');
        }
        return num;
    }

    async sendWaitMessage(ctx, text = "⏳ جاري جمع المعلومات، يرجى الانتظار...") {
        return await ctx.reply(text);
    }

    async deleteMessage(ctx, messageId) {
        try {
            await ctx.deleteMessage(messageId);
        } catch (error) {
            console.error('Error deleting message:', error.message);
        }
    }
}

// خدمة Instagram
class InstagramService extends SocialMediaService {
    async handleInstagram(ctx) {
        const username = ctx.message.text.replace('@', '') || ctx.message.text;
        const waitMsg = await this.sendWaitMessage(ctx, "⏳ جاري جمع معلومات إنستجرام، يرجى الانتظار...");

        try {
            const result = await this.getInstagramInfo(username);
            
            if (result.photoBuffer) {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.replyWithPhoto(
                    { source: result.photoBuffer },
                    { caption: result.info, parse_mode: 'HTML' }
                );
            } else {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.reply(result.info, { parse_mode: 'HTML' });
            }
        } catch (error) {
            await this.deleteMessage(ctx, waitMsg.message_id);
            await ctx.reply(`❌ خطأ في جلب بيانات انستقرام: ${error.message}`, { parse_mode: 'HTML' });
        }
    }

    async getInstagramInfo(username) {
        const url = `https://www.instagram.com/${username}/`;
        const headers = {
            'User-Agent': this.getRandomUserAgent(),
            'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8'
        };

        try {
            const response = await axios.get(url, { headers, timeout: 15000 });
            const $ = cheerio.load(response.data);

            // استخراج البيانات من meta tags
            const title = $('title').text() || 'N/A';
            const description = $('meta[name="description"]').attr('content') || 'N/A';
            
            // البحث عن صورة الملف الشخصي
            let profileImage = '';
            $('meta[property="og:image"]').each((i, elem) => {
                const content = $(elem).attr('content');
                if (content && content.includes('instagram')) {
                    profileImage = content;
                }
            });

            // استخراج البيانات من JSON المضمن
            let userData = {};
            try {
                const scriptContent = $('script[type="application/ld+json"]').html();
                if (scriptContent) {
                    userData = JSON.parse(scriptContent);
                }
            } catch (e) {
                console.log('Error parsing JSON data:', e.message);
            }

            // محاولة استخراج تاريخ الإنشاء
            let creationDate = "غير متوفر";
            if (userData.dateCreated) {
                creationDate = this.extractCreationDate(userData.dateCreated);
            }

            // استخراج الإحصائيات من الوصف
            const followers = this.extractFollowers(description);
            const following = this.extractFollowing(description);
            const posts = this.extractPosts(description);

            const info = `
📊 <b>معلومات حساب Instagram:</b>
━━━━━━━━━━━━━━━━
🆔 <b>اسم المستخدم:</b> @${username}
👤 <b>الاسم الكامل:</b> ${title.replace('• Instagram', '').replace('Instagram', '').trim()}
📝 <b>البايو:</b> ${description.split('•')[0]?.trim() || 'لا يوجد'}
📅 <b>تاريخ الإنشاء:</b> ${creationDate}

📈 <b>الإحصائيات:</b>
• المتابعون: ${this.formatNumber(followers)}
• يتابع: ${this.formatNumber(following)}
• المنشورات: ${this.formatNumber(posts)}

🔍 <b>معلومات إضافية:</b>
• الحساب الخاص: ${description.includes('خاص') || description.includes('Private') ? 'نعم 🔒' : 'لا 🔓'}
• الحساب الموثق: ${title.includes('✅') || description.includes('Verified') ? 'نعم ✅' : 'لا ❌'}

🌐 <b>رابط الحساب:</b> https://instagram.com/${username}
━━━━━━━━━━━━━━━━
            `.trim();

            let photoBuffer = null;
            if (profileImage) {
                photoBuffer = await this.downloadImage(profileImage, `${username}_instagram.jpg`);
            }

            return { info, photoBuffer };

        } catch (error) {
            if (error.response && error.response.status === 404) {
                throw new Error('الحساب غير موجود على انستجرام');
            }
            throw new Error('لم يتم العثور على الحساب أو تم حظر الوصول');
        }
    }

    extractFollowers(description) {
        const matches = description.match(/(\d+(?:,\d+)*)\s*(متابع|Followers|follower)/);
        return matches ? parseInt(matches[1].replace(/,/g, '')) : 'غير متوفر';
    }

    extractFollowing(description) {
        const matches = description.match(/(\d+(?:,\d+)*)\s*(يتبع|Following|following)/);
        return matches ? parseInt(matches[1].replace(/,/g, '')) : 'غير متوفر';
    }

    extractPosts(description) {
        const matches = description.match(/(\d+(?:,\d+)*)\s*(منشور|Post|post)/);
        return matches ? parseInt(matches[1].replace(/,/g, '')) : 'غير متوفر';
    }
}

// خدمة Twitter
class TwitterService extends SocialMediaService {
    async handleTwitter(ctx) {
        const username = ctx.message.text.replace('@', '') || ctx.message.text;
        const waitMsg = await this.sendWaitMessage(ctx, "⏳ جاري جمع معلومات تويتر، يرجى الانتظار...");

        try {
            const result = await this.getTwitterInfo(username);
            
            if (result.photoBuffer) {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.replyWithPhoto(
                    { source: result.photoBuffer },
                    { caption: result.info, parse_mode: 'HTML' }
                );
            } else {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.reply(result.info, { parse_mode: 'HTML' });
            }
        } catch (error) {
            await this.deleteMessage(ctx, waitMsg.message_id);
            await ctx.reply(`❌ خطأ في جلب بيانات تويتر: ${error.message}`, { parse_mode: 'HTML' });
        }
    }

    async getTwitterInfo(username) {
        const url = `https://twitter.com/${username}`;
        const headers = {
            'User-Agent': this.getRandomUserAgent(),
            'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8'
        };

        try {
            const response = await axios.get(url, { headers, timeout: 15000 });
            const $ = cheerio.load(response.data);

            const title = $('title').text() || 'N/A';
            const description = $('meta[name="description"]').attr('content') || 'N/A';
            
            // البحث عن صورة الملف الشخصي
            let profileImage = '';
            $('img').each((i, elem) => {
                const src = $(elem).attr('src');
                const alt = $(elem).attr('alt') || '';
                if (src && (src.includes('profile_images') || src.includes('twimg')) && 
                    (alt.includes(username) || alt.includes('Profile'))) {
                    profileImage = src;
                }
            });

            if (profileImage && !profileImage.startsWith('http')) {
                profileImage = `https:${profileImage}`;
            }

            // استخراج تاريخ الإنشاء
            let creationDate = "غير متوفر";
            $('span, div').each((i, elem) => {
                const text = $(elem).text();
                if (text.includes('انضم') || text.includes('Joined') || text.includes('since')) {
                    creationDate = this.extractCreationDate(text);
                }
            });

            // استخراج الإحصائيات
            let followers = "غير متوفر";
            let following = "غير متوفر";
            $('a[href*="/followers"], a[href*="/following"]').each((i, elem) => {
                const text = $(elem).text();
                if (text.includes('متابع') || text.includes('Follower')) {
                    const match = text.match(/(\d+(?:,\d+)*)/);
                    followers = match ? match[1] : "غير متوفر";
                } else if (text.includes('يتبع') || text.includes('Following')) {
                    const match = text.match(/(\d+(?:,\d+)*)/);
                    following = match ? match[1] : "غير متوفر";
                }
            });

            const verified = title.includes('✅') || $('svg[aria-label="Verified account"]').length > 0;

            const info = `
📱 <b>معلومات حساب Twitter:</b>
━━━━━━━━━━━━━━━━
🔹 <b>يوزر الحساب:</b> @${username}
🔸 <b>اسم الحساب:</b> ${title.replace(' على X', '').replace(' on X', '').trim()}
📅 <b>تاريخ الإنشاء:</b> ${creationDate}
✅ <b>التوثيق:</b> ${verified ? 'موثق ✅' : 'غير موثق ❌'}
👤 <b>إجمالي المتابعين:</b> ${followers}
👥 <b>إجمالي الذين يتابعهم:</b> ${following}
🔗 <b>الوصف:</b> ${description.substring(0, 200)}${description.length > 200 ? '...' : ''}

🌐 <b>رابط الحساب:</b> https://twitter.com/${username}
━━━━━━━━━━━━━━━━
الطريقه البديله الطريقه الرئيسيه لاتعمل لوجود مشكله في واجهه برمجه التطبيقات 😔
            `.trim();

            let photoBuffer = null;
            if (profileImage) {
                photoBuffer = await this.downloadImage(profileImage, `${username}_twitter.jpg`);
            }

            return { info, photoBuffer };

        } catch (error) {
            if (error.response && error.response.status === 404) {
                throw new Error('الحساب غير موجود على تويتر');
            }
            throw new Error('لم يتم العثور على الحساب أو تم حظر الوصول');
        }
    }
}

// خدمة Snapchat
class SnapchatService extends SocialMediaService {
    async handleSnapchat(ctx) {
        const username = ctx.message.text.replace('@', '') || ctx.message.text;
        const waitMsg = await this.sendWaitMessage(ctx, "⏳ جاري جمع معلومات سناب شات، يرجى الانتظار...");

        try {
            const result = await this.getSnapchatInfo(username);
            await this.deleteMessage(ctx, waitMsg.message_id);
            await ctx.reply(result.info, { parse_mode: 'HTML' });
        } catch (error) {
            await this.deleteMessage(ctx, waitMsg.message_id);
            await ctx.reply(`❌ خطأ في جلب بيانات سناب شات: ${error.message}`, { parse_mode: 'HTML' });
        }
    }

    async getSnapchatInfo(username) {
        const url = `https://www.snapchat.com/add/${username}`;
        const headers = {
            'User-Agent': this.getRandomUserAgent(),
            'Accept': 'text/html',
            'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8'
        };

        try {
            const response = await axios.get(url, { headers, timeout: 15000 });
            const $ = cheerio.load(response.data);

            const title = $('title').text() || 'N/A';
            const description = $('meta[name="description"]').attr('content') || 'N/A';

            // طريقة بديلة لاستخراج تاريخ الإنشاء
            let creationDate = "غير متوفر";
            try {
                $('script[type="application/ld+json"]').each((i, elem) => {
                    try {
                        const data = JSON.parse($(elem).html());
                        if (data.dateCreated) {
                            creationDate = this.extractCreationDate(data.dateCreated);
                        }
                    } catch (e) {
                        // تجاهل الأخطاء في تحليل JSON
                    }
                });

                if (creationDate === "غير متوفر") {
                    $('*').each((i, elem) => {
                        const text = $(elem).text();
                        if (text.includes('تاريخ الإنشاء') || text.includes('انشئ في') || text.includes('created')) {
                            creationDate = this.extractCreationDate(text);
                        }
                    });
                }
            } catch (e) {
                console.error('Error extracting creation date:', e.message);
            }

            const info = `
📱 <b>معلومات حساب Snapchat:</b>
━━━━━━━━━━━━━━━━
🔹 <b>يوزر الحساب:</b> ${username}
🔸 <b>اسم الحساب:</b> ${title.replace(' on Snapchat', '').trim()}
📅 <b>تاريخ الإنشاء:</b> ${creationDate}
🔗 <b>الوصف:</b> ${description}
👤 <b>رابط الإضافة:</b> ${url}
━━━━━━━━━━━━━━━━
            `.trim();

            return { info };

        } catch (error) {
            if (error.response && error.response.status === 404) {
                throw new Error('الحساب غير موجود على سناب شات');
            }
            throw new Error('لم يتم العثور على الحساب أو تم حظر الوصول');
        }
    }
}

// خدمة YouTube
class YouTubeService extends SocialMediaService {
    async handleYouTube(ctx) {
        const username = ctx.message.text.replace('@', '') || ctx.message.text;
        const waitMsg = await this.sendWaitMessage(ctx, "⏳ جاري جمع معلومات يوتيوب، يرجى الانتظار...");

        try {
            const result = await this.getYouTubeInfo(username);
            
            if (result.photoBuffer) {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.replyWithPhoto(
                    { source: result.photoBuffer },
                    { caption: result.info, parse_mode: 'HTML' }
                );
            } else {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.reply(result.info, { parse_mode: 'HTML' });
            }
        } catch (error) {
            await this.deleteMessage(ctx, waitMsg.message_id);
            await ctx.reply(`❌ خطأ في جلب بيانات اليوتيوب: ${error.message}`, { parse_mode: 'HTML' });
        }
    }

    async getYouTubeInfo(username) {
        const url = `https://www.youtube.com/@${username}`;
        const headers = {
            'User-Agent': this.getRandomUserAgent()
        };

        try {
            const response = await axios.get(url, { headers, timeout: 15000 });
            const $ = cheerio.load(response.data);

            const title = $('title').text() || 'N/A';
            const description = $('meta[name="description"]').attr('content') || 'N/A';
            
            // البحث عن صورة القناة
            let channelImage = '';
            $('link[rel="image_src"], meta[property="og:image"]').each((i, elem) => {
                const href = $(elem).attr('href') || $(elem).attr('content');
                if (href && href.includes('ytimg')) {
                    channelImage = href;
                }
            });

            // استخراج عدد المشتركين
            let subscriberCount = 'غير متوفر';
            const scriptContent = $('script').html();
            if (scriptContent) {
                const subscriberMatch = scriptContent.match(/"subscriberCountText":{"runs":\[\{"text":"([^"]+)"/);
                if (subscriberMatch) {
                    subscriberCount = subscriberMatch[1];
                }
            }

            // استخراج تاريخ الإنشاء
            let creationDate = "غير متوفر";
            try {
                const aboutUrl = `https://www.youtube.com/@${username}/about`;
                const aboutResponse = await axios.get(aboutUrl, { headers });
                const about$ = cheerio.load(aboutResponse.data);
                
                about$('*').each((i, elem) => {
                    const text = about$(elem).text();
                    if (text.includes('تاريخ الانضمام') || text.includes('Joined')) {
                        const parent = about$(elem).parent().parent();
                        const dateElement = parent.next() || parent.find('yt-formatted-string#text');
                        if (dateElement) {
                            const dateText = dateElement.text().trim();
                            creationDate = this.extractCreationDate(dateText);
                        }
                    }
                });
            } catch (e) {
                console.error('Error extracting creation date:', e.message);
            }

            const info = `
📱 <b>معلومات حساب YouTube:</b>
━━━━━━━━━━━━━━━━
🔹 <b>يوزر الحساب:</b> @${username}
🔸 <b>اسم القناة:</b> ${title.replace(' - YouTube', '').trim()}
📅 <b>تاريخ الإنشاء:</b> ${creationDate}
👤 <b>عدد المشتركين:</b> ${subscriberCount}
🔗 <b>الوصف:</b> ${description.substring(0, 200)}${description.length > 200 ? '...' : ''}
📺 <b>رابط القناة:</b> ${url}
━━━━━━━━━━━━━━━━
الطريقه البديله اذا لم تعمل الاساسيه
            `.trim();

            let photoBuffer = null;
            if (channelImage) {
                photoBuffer = await this.downloadImage(channelImage, `${username}_youtube.jpg`);
            }

            return { info, photoBuffer };

        } catch (error) {
            if (error.response && error.response.status === 404) {
                throw new Error('القناة غير موجودة على يوتيوب');
            }
            throw new Error('لم يتم العثور على القناة أو تم حظر الوصول');
        }
    }
}

// خدمة Telegram
class TelegramService extends SocialMediaService {
    async handleTelegram(ctx) {
        const username = ctx.message.text.replace('@', '') || ctx.message.text;
        const waitMsg = await this.sendWaitMessage(ctx, "⏳ جاري جمع معلومات تيليجرام، يرجى الانتظار...");

        try {
            const result = await this.getTelegramInfo(username);
            
            if (result.photoBuffer) {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.replyWithPhoto(
                    { source: result.photoBuffer },
                    { caption: result.info, parse_mode: 'HTML' }
                );
            } else {
                await this.deleteMessage(ctx, waitMsg.message_id);
                await ctx.reply(result.info, { parse_mode: 'HTML' });
            }
        } catch (error) {
            await this.deleteMessage(ctx, waitMsg.message_id);
            await ctx.reply(`❌ خطأ في جلب بيانات التليجرام: ${error.message}`, { parse_mode: 'HTML' });
        }
    }

    async getTelegramInfo(username) {
        const url = `https://t.me/${username}`;
        const headers = {
            'User-Agent': this.getRandomUserAgent()
        };

        try {
            const response = await axios.get(url, { headers, timeout: 15000 });
            const $ = cheerio.load(response.data);

            const title = $('meta[property="og:title"]').attr('content') || 'N/A';
            const description = $('meta[property="og:description"]').attr('content') || 'N/A';
            const image = $('meta[property="og:image"]').attr('content') || '';

            // استخراج تاريخ الإنشاء
            let creationDate = "غير متوفر";
            $('meta').each((i, elem) => {
                const content = $(elem).attr('content');
                if (content && (content.includes('تاريخ الإنشاء') || content.toLowerCase().includes('creation date'))) {
                    creationDate = this.extractCreationDate(content);
                }
            });

            const info = `
📱 <b>معلومات حساب Telegram:</b>
━━━━━━━━━━━━━━━━
🔹 <b>يوزر الحساب:</b> @${username}
🔸 <b>اسم الحساب:</b> ${title}
📅 <b>تاريخ الإنشاء:</b> ${creationDate}
🔗 <b>الوصف:</b> ${description}
👤 <b>رابط الحساب:</b> ${url}
━━━━━━━━━━━━━━━━
            `.trim();

            let photoBuffer = null;
            if (image) {
                photoBuffer = await this.downloadImage(image, `${username}_telegram.jpg`);
            }

            return { info, photoBuffer };

        } catch (error) {
            if (error.response && error.response.status === 404) {
                throw new Error('الحساب غير موجود على تيليجرام');
            }
            throw new Error('لم يتم العثور على الحساب أو تم حظر الوصول');
        }
    }
}

// مدير الخدمات الرئيسي
class SocialMediaBotManager {
    constructor() {
        this.instagramService = new InstagramService();
        this.twitterService = new TwitterService();
        this.snapchatService = new SnapchatService();
        this.youtubeService = new YouTubeService();
        this.telegramService = new TelegramService();
        
        this.services = {
            'IG': this.instagramService,
            'Tw': this.twitterService,
            'Sn': this.snapchatService,
            'YT': this.youtubeService,
            'Tele': this.telegramService
        };

        this.userStates = new Map();
    }

    // إنشاء القائمة الرئيسية
    createMainMenu() {
        return Markup.inlineKeyboard([
            [
                Markup.button.callback(' معلومات تيك توك 🎥', 'Tik'),
                Markup.button.callback(' معلومات انستقرام 💌', 'IG')
            ],
            [
                Markup.button.callback(' معلومات تويتر[𝐗]🐦', 'Tw'),
                Markup.button.callback(' معلومات سناب شات 👻', 'Sn')
            ],
            [
                Markup.button.callback(' معلومات يوتيوب 📺', 'YT'),
                Markup.button.callback(' معلومات تلجرام 🔮', 'Tele')
            ],
            [
                Markup.button.callback(' معلومات رقم الهاتف 📞', 'PH'),
                Markup.button.callback('🖼️ رفع جودة الصور', 'EnhanceImage')
            ],
            [
                Markup.button.callback('التواصل مع المطور 👨‍🎓', 'developer_contact')
            ]
        ]);
    }

    // معالجة استدعاءات الأزرار
    async handleCallbackQuery(ctx) {
        const callbackData = ctx.callbackQuery.data;
        const userId = ctx.from.id;

        try {
            await ctx.answerCbQuery();

            if (this.services[callbackData]) {
                const service = this.services[callbackData];
                this.userStates.set(userId, { service: callbackData });
                
                await ctx.reply(service.services[callbackData].text);
            } else if (callbackData === 'developer_contact') {
                await ctx.reply(
                    '👨‍💻 للمراسلة والتواصل مع المطور:\n\n' +
                    '📧 Email: developer@example.com\n' +
                    '📱 Telegram: @developer_username\n' +
                    '🌐 Website: https://example.com'
                );
            } else {
                await ctx.reply('🚧 هذه الخدمة قيد التطوير حالياً');
            }
        } catch (error) {
            console.error('Error handling callback:', error);
            await ctx.reply('❌ حدث خطأ أثناء معالجة طلبك');
        }
    }

    // معالجة الرسائل النصية
    async handleMessage(ctx) {
        const userId = ctx.from.id;
        const userState = this.userStates.get(userId);

        if (userState && this.services[userState.service]) {
            const service = this.services[userState.service];
            await service.services[userState.service].handler(ctx);
            this.userStates.delete(userId);
        } else {
            // إذا لم يكن هناك حالة مستخدم، عرض القائمة الرئيسية
            await this.showMainMenu(ctx);
        }
    }

    // عرض القائمة الرئيسية
    async showMainMenu(ctx) {
        const menu = this.createMainMenu();
        await ctx.reply(
            '🌟 <b>اختر الخدمة التي ترغب فيها من القائمة أدناه:</b>',
            {
                parse_mode: 'HTML',
                ...menu
            }
        );
    }

    // معالجة أمر /start
    async handleStart(ctx) {
        await ctx.reply(
            'مرحباً بك في بوت خدمات السوشيال ميديا! 🤖\n\n' +
            'يمكنك استخدام هذا البوت للحصول على معلومات الحسابات من مختلف المنصات.\n\n' +
            '🔍 <b>الميزات المتاحة:</b>\n' +
            '• معلومات حساب انستجرام\n' +
            '• معلومات حساب تويتر\n' +
            '• معلومات حساب سناب شات\n' +
            '• معلومات قناة يوتيوب\n' +
            '• معلومات حساب تيليجرام\n\n' +
            'اختر الخدمة التي تريدها من القائمة:',
            { parse_mode: 'HTML' }
        );
        
        await this.showMainMenu(ctx);
    }

    // معالجة أمر /help
    async handleHelp(ctx) {
        await ctx.reply(
            '💡 <b>كيفية استخدام البوت:</b>\n\n' +
            '1. اختر الخدمة التي تريدها من القائمة الرئيسية\n' +
            '2. أرسل اسم المستخدم للحساب الذي تريد معلومات عنه\n' +
            '3. انتظر قليلاً حتى نجمع المعلومات لك\n\n' +
            '📝 <b>ملاحظات:</b>\n' +
            '• تأكد من كتابة اسم المستخدم بشكل صحيح\n' +
            '• بعض الخدمات قد لا تعمل بسبب قيود المنصات\n' +
            '• المعلومات المقدمة هي للاستخدام القانوني فقط\n\n' +
            'للإبلاغ عن مشاكل: @developer_username',
            { parse_mode: 'HTML' }
        );
    }
}

// تهيئة وتشغيل البوت
const botManager = new SocialMediaBotManager();

// تسجيل معالجات الأحداث
bot.start((ctx) => botManager.handleStart(ctx));
bot.help((ctx) => botManager.handleHelp(ctx));
bot.on('callback_query', (ctx) => botManager.handleCallbackQuery(ctx));
bot.on('message', (ctx) => botManager.handleMessage(ctx));

// معالجة الأخطاء
bot.catch((err, ctx) => {
    console.error(`Error for ${ctx.updateType}:`, err);
    ctx.reply('❌ حدث خطأ غير متوقع في البوت');
});

console.log('🤖 بوت خدمات السوشيال ميديا يعمل...');
bot.launch().then(() => {
    console.log('✅ البوت يعمل بنجاح!');
});


process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));