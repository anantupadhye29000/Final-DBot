const WebSocket = require('ws');

// --- CONFIGURATION (सेटिंग्स) ---
const API_TOKEN = '1RIMaKuo2mNysd9'; // तुमचा API टोकन इथे टाका
const SYMBOL = 'R_100';      // Volatility 100 Index (सर्वात फास्ट मार्केट)
const INITIAL_STAKE = 1;    // पहिली ट्रेड अमाऊंट $10
const MARTINGALE = 2.1;      // लॉस झाल्यावर रिकव्हरीसाठी गुणाकार (Multiplier)
const CURRENCY = 'USD';
const DURATION = 1;          // 1 Tick Trade

// --- Global Variables ---
const app_id = 1089; 
const ws = new WebSocket(`wss://ws.binaryws.com/websockets/v3?app_id=${app_id}`);

let isTrading = false;       // ट्रेड चालू आहे का हे तपासण्यासाठी
let currentStake = INITIAL_STAKE; // सध्याची स्टेक व्हॅल्यू
let lastTickPrice = 0;       // मागील किंमत (Trend ओळखण्यासाठी)

// --- Helper for Logs ---
function log(type, message) {
    const time = new Date().toLocaleTimeString();
    console.log(`[${time}] [${type}] ${message}`);
}

// --- WebSocket Connection ---
ws.on('open', function open() {
    log('CONN', 'Connected to Deriv Server.');
    log('AUTH', 'Authorizing...');
    ws.send(JSON.stringify({ authorize: API_TOKEN }));
});

ws.on('message', function incoming(data) {
    const response = JSON.parse(data);

    // 1. Authorization & Setup
    if (response.msg_type === 'authorize') {
        log('SUCCESS', `Logged in! Balance: ${response.authorize.balance} ${response.authorize.currency}`);
        log('INFO', 'Subscribing to Ticks & Trades...');
        
        // Ticks आणि Trade Updates दोन्ही सबस्क्राईब करा
        ws.send(JSON.stringify({ ticks: SYMBOL }));
        ws.send(JSON.stringify({ proposal_open_contract: 1, subscribe: 1 }));
    }

    // 2. Error Handling
    if (response.error) {
        log('ERROR', `Code: ${response.error.code} | Msg: ${response.error.message}`);
        // एरर आली तरी बोट थांबू नये म्हणून रिसेट करा
        isTrading = false;
    }

    // 3. Tick Update (Market Price & Logic)
    if (response.msg_type === 'tick') {
        const price = response.tick.quote;
        
        // Trend Logic: जर किंमत वाढली तर CALL, कमी झाली तर PUT
        let contractType = 'CALL';
        if (price < lastTickPrice) {
            contractType = 'PUT';
        }
        lastTickPrice = price; // अपडेट किंमत

        // --- TRADE EXECUTION ---
        if (!isTrading) {
            log('STRATEGY', `Market Price: ${price} | Signal: ${contractType}`);
            placeTrade(contractType);
            isTrading = true; // नवीन ट्रेड ब्लॉक करा जोपर्यंत रिझल्ट येत नाही
        }
    }

    // 4. Trade Confirmation
    if (response.msg_type === 'buy') {
        log('TRADE_OPEN', `Trade Placed! ID: ${response.buy.contract_id} | Stake: $${currentStake}`);
    }

    // 5. Trade Result (Win/Loss Checking)
    if (response.msg_type === 'proposal_open_contract') {
        const contract = response.proposal_open_contract;

        // फक्त आपलाच चालू ट्रेड तपासा आणि तो संपला आहे का ते पहा (is_sold)
        if (contract.is_sold && isTrading) {
            const profit = contract.profit;

            if (profit > 0) {
                log('WIN', `✅ Profit: +$${profit}`);
                currentStake = INITIAL_STAKE; // जिंकलो, स्टेक रिसेट करा
            } else {
                log('LOSS', `❌ Loss: ${profit}`);
                currentStake = (currentStake * MARTINGALE).toFixed(2); // हरलो, स्टेक वाढवा
                log('MARTINGALE', `Next Stake calculated: $${currentStake}`);
            }

            // रिझल्ट आला, आता लगेच पुढचा ट्रेड घेण्यासाठी फ्लॅग मोकळा करा
            log('RESET', 'Ready for next trade...');
            isTrading = false; 
        }
    }
});

// फंक्शन: ट्रेड लावण्यासाठी (Instant Buy)
function placeTrade(type) {
    const buyReq = {
        "buy": 1,
        "price": currentStake, // डायनॅमिक स्टेक (Martingale साठी)
        "parameters": {
            "amount": currentStake,
            "basis": "stake",
            "contract_type": type, // CALL किंवा PUT
            "currency": CURRENCY,
            "duration": DURATION,
            "duration_unit": "t",
            "symbol": SYMBOL
        }
    };
    ws.send(JSON.stringify(buyReq));
}

ws.on('close', function close() {
    log('DISCONNECT', 'Server disconnected. Reconnecting...');
    // ऑटो रिकनेक्ट फंक्शन हवे असल्यास इथे टाकता येईल
});
