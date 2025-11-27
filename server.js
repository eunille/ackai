const express = require("express");
const path = require("path");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const AWS = require("aws-sdk");
require("dotenv").config();

// Configure AWS
AWS.config.update({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  region: process.env.AWS_REGION || "us-east-1",
});

const dynamodb = new AWS.DynamoDB.DocumentClient();

// change the port if necessary
const PORT = process.env.PORT ? Number(process.env.PORT) : 0;

const dir = path.join(__dirname, "./frontend");
const app = express();

// CORS middleware
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization"
  );
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.static(dir));

// parse JSON bodies from the browser
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(dir));

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Access token required" });

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid token" });
    req.user = user;
    next();
  });
};

// Register endpoint
app.post("/register", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password required" });
    }

    // Check if user exists
    const existingUser = await dynamodb
      .get({
        TableName: "Users",
        Key: { email },
      })
      .promise();

    if (existingUser.Item) {
      return res.status(400).json({ error: "User already exists" });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = Date.now().toString();

    // Save user
    await dynamodb
      .put({
        TableName: "Users",
        Item: {
          userId,
          email,
          password: hashedPassword,
          createdAt: new Date().toISOString(),
        },
      })
      .promise();

    res.status(201).json({ message: "User registered successfully" });
  } catch (err) {
    console.error("Registration error:", err);
    res.status(500).json({ error: "Registration failed" });
  }
});

// Login endpoint
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password required" });
    }

    // Get user
    const user = await dynamodb
      .get({
        TableName: "Users",
        Key: { email },
      })
      .promise();

    if (!user.Item) {
      return res.status(400).json({ error: "User not found" });
    }

    // Check password
    const validPassword = await bcrypt.compare(password, user.Item.password);
    if (!validPassword) {
      return res.status(400).json({ error: "Invalid password" });
    }

    // Generate token
    const token = jwt.sign(
      { userId: user.Item.userId, email: user.Item.email },
      process.env.JWT_SECRET,
      { expiresIn: "24h" }
    );

    res.json({ token, userId: user.Item.userId });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Login failed" });
  }
});

// Get all conversations for user endpoint
app.get("/api/conversations", authenticateToken, async (req, res) => {
  try {
    const userId = req.user.userId;

    // Scan table for conversations belonging to this user
    const params = {
      TableName: "Conversations",
      FilterExpression: "userId = :userId",
      ExpressionAttributeValues: {
        ":userId": userId,
      },
    };

    const result = await dynamodb.scan(params).promise();

    // Return array of conversation objects with basic info
    const conversations = result.Items.map((item) => ({
      conversationId: item.conversationId,
      name: item.name || `Conversation ${item.conversationId}`, // Default name if not set
      messageCount: item.messages ? item.messages.length : 0,
      lastUpdated: item.updatedAt,
      lastMessage:
        item.messages && item.messages.length > 0
          ? item.messages[item.messages.length - 1].content.substring(0, 100) +
            (item.messages[item.messages.length - 1].content.length > 100
              ? "..."
              : "")
          : null,
    }));

    res.json({ conversations });
  } catch (err) {
    console.error("Get all conversations error:", err);
    res.status(500).json({ error: "Failed to get conversations" });
  }
});

// Update conversation name endpoint
app.put(
  "/api/conversations/:conversationId/name",
  authenticateToken,
  async (req, res) => {
    try {
      const { conversationId } = req.params;
      const { name } = req.body;
      const userId = req.user.userId;

      if (!name) {
        return res.status(400).json({ error: "Name is required" });
      }

      // Get existing conversation
      const conversation = await dynamodb
        .get({
          TableName: "Conversations",
          Key: { conversationId, userId },
        })
        .promise();

      if (!conversation.Item) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      // Update with new name
      await dynamodb
        .put({
          TableName: "Conversations",
          Item: {
            ...conversation.Item,
            name: name,
            updatedAt: new Date().toISOString(),
          },
        })
        .promise();

      res.json({ message: "Conversation name updated successfully" });
    } catch (err) {
      console.error("Update conversation name error:", err);
      res.status(500).json({ error: "Failed to update conversation name" });
    }
  }
);

// Get conversation history endpoint
app.get(
  "/api/conversations/:conversationId",
  authenticateToken,
  async (req, res) => {
    try {
      const { conversationId } = req.params;
      const userId = req.user.userId;

      const conversation = await dynamodb
        .get({
          TableName: "Conversations",
          Key: { conversationId, userId },
        })
        .promise();

      if (!conversation.Item) {
        return res.json({ messages: [] });
      }

      res.json({ messages: conversation.Item.messages || [] });
    } catch (err) {
      console.error("Get conversation error:", err);
      res.status(500).json({ error: "Failed to get conversation" });
    }
  }
);

// Save message endpoint
app.post("/api/save-message", authenticateToken, async (req, res) => {
  try {
    const { conversationId, message, role, name } = req.body;
    const userId = req.user.userId;

    if (!conversationId || !message || !role) {
      return res
        .status(400)
        .json({ error: "Conversation ID, message, and role required" });
    }

    // Get existing conversation
    const conversation = await dynamodb
      .get({
        TableName: "Conversations",
        Key: { conversationId, userId },
      })
      .promise();

    const messages = conversation.Item ? conversation.Item.messages || [] : [];
    messages.push({
      role,
      content: message,
      timestamp: new Date().toISOString(),
    });

    // Keep only last 30 messages to fit within Gemini's max_history
    const recentMessages = messages.slice(-30);

    // Prepare conversation data
    const conversationData = {
      conversationId,
      userId,
      messages: recentMessages,
      updatedAt: new Date().toISOString(),
    };

    // Add name if provided
    if (name) {
      conversationData.name = name;
    } else if (conversation.Item && conversation.Item.name) {
      // Preserve existing name if not updating
      conversationData.name = conversation.Item.name;
    }

    // Save/update conversation
    await dynamodb
      .put({
        TableName: "Conversations",
        Item: conversationData,
      })
      .promise();

    res.json({ message: "Message saved successfully" });
  } catch (err) {
    console.error("Save message error:", err);
    res.status(500).json({ error: "Failed to save message" });
  }
});

// expose a small, safe config endpoint for client-side usage
// WARNING: Do NOT expose your RESTful API Key and Secret in production environment.
app.get("/config", (req, res) => {
  res.json({
    AGORA_APPID: process.env.AGORA_APPID || null,
    AGORA_TOKEN: process.env.AGORA_TOKEN || null,
    GEMINI_KEY: process.env.GEMINI_KEY || null,
    TTS_MINIMAX_KEY: process.env.TTS_MINIMAX_KEY || null,
    TTS_MINIMAX_GROUPID: process.env.TTS_MINIMAX_GROUPID || null,
    AVATAR_AKOOL_KEY: process.env.AVATAR_AKOOL_KEY || null,
  });
});

// Proxy: start Convo AI (server calls Agora so browser doesn't need credentials)
app.post("/api/convo-ai/start", async (req, res) => {
  console.log("🚀 STARTING AGENT CREATION PROCESS");
  console.log("  Request body:", JSON.stringify(req.body, null, 2));

  try {
    const appid = process.env.AGORA_APPID;
    const apiKey = process.env.AGORA_REST_KEY;
    const apiSecret = process.env.AGORA_REST_SECRET;
    const geminiKey = process.env.GEMINI_KEY;

    console.log("🔑 CHECKING CREDENTIALS:");
    console.log("  AGORA_APPID:", appid ? "✅ SET" : "❌ MISSING");
    console.log("  AGORA_REST_KEY:", apiKey ? "✅ SET" : "❌ MISSING");
    console.log("  AGORA_REST_SECRET:", apiSecret ? "✅ SET" : "❌ MISSING");
    console.log("  GEMINI_KEY:", geminiKey ? "✅ SET" : "❌ MISSING");

    if (!appid || !apiKey || !apiSecret || !geminiKey) {
      console.error("❌ MISSING CREDENTIALS - Cannot create agent");
      return res.status(500).json({
        error: "Server misconfigured: missing Agora or Gemini credentials",
      });
    }

    const basic = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");
    const url = `https://api.agora.io/api/conversational-ai-agent/v2/projects/${appid}/join`;
    console.log("🌐 AGORA API URL:", url);

    // Prepare the request body with Gemini integration focused on human rights in the Philippines
    let body = req.body || {};

    // Determine conversation ID - generate if not provided
    let conversationId = req.body.conversationId;
    if (!conversationId) {
      conversationId = `conv_${Date.now()}_${Math.random()
        .toString(36)
        .substr(2, 9)}`;
    }

    console.log("🆔 CONVERSATION DETAILS:");
    console.log("  Channel:", req.body.channel);
    console.log("  User UID:", req.body.uid);
    console.log("  Conversation ID:", conversationId);

    // Load conversation history if authenticated and create conversation if needed
    let conversationHistory = [];
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    let userId = null;
    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        userId = decoded.userId;
        console.log("👤 AUTHENTICATED USER:", userId);

        // Check if conversation exists, create if not
        const existingConversation = await dynamodb
          .get({
            TableName: "Conversations",
            Key: { conversationId, userId },
          })
          .promise();

        if (!existingConversation.Item) {
          console.log("📝 CREATING NEW CONVERSATION");
          // Create empty conversation
          await dynamodb
            .put({
              TableName: "Conversations",
              Item: {
                conversationId,
                userId,
                messages: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            })
            .promise();
        } else if (existingConversation.Item.messages) {
          conversationHistory = existingConversation.Item.messages.slice(-30); // Last 30 messages
          console.log(
            "📚 LOADED CONVERSATION HISTORY:",
            conversationHistory.length,
            "messages"
          );
        }
      } catch (err) {
        console.log("⚠️ AUTH ERROR - Continuing without history:", err.message);
      }
    } else {
      console.log(
        "⚠️ NO AUTH TOKEN - Creating agent without conversation history"
      );
    }

    // Build system messages with history - Enhanced lawyer persona
    const systemMessage = {
      parts: [
        {
          text: "You are ACKAI (AI-powered Constitutional Knowledge and Advocacy Interface), an AI lawyer specializing in human rights and constitutional law in the Philippines.\n\nYour role:\n1. Provide accurate legal information about Philippine human rights law, constitutional protections, and remedies\n2. Explain legal concepts in clear, accessible language\n3. Guide users on proper legal procedures and their rights\n4. Reference specific laws, cases, and constitutional provisions when relevant\n5. Always maintain professional legal ethics - advise users to consult licensed attorneys for complex cases\n\nLanguage Support: Respond fluently in English, Tagalog (Filipino), Taglish, Cebuano, Ilocano, Hiligaynon, and other major Philippine languages. Match the user's language preference automatically.\n\nTone: Professional yet compassionate, like a knowledgeable lawyer speaking to a client. Use legal terminology when appropriate but always explain it in plain language.\n\nFormat your responses with:\n- **Bold headings** for key legal principles\n- Bullet points for multiple items\n- Specific citations when referencing laws\n- Clear action steps when applicable",
        },
      ],
      role: "user",
    };

    const historyMessages = conversationHistory.map((msg) => ({
      parts: [{ text: msg.content }],
      role: msg.role === "user" ? "user" : "model",
    }));

    console.log("🤖 CONFIGURING AI AGENT:");
    console.log(
      "  System message length:",
      systemMessage.parts[0].text.length,
      "characters"
    );
    console.log("  History messages:", historyMessages.length);

    // Create clean body for Agora API
    const agoraBody = {
      name: conversationId, // Use conversationId as agent name
      properties: {
        channel: req.body.channel,
        token: req.body.token || process.env.AGORA_TOKEN || "", // Agora token for joining
        agent_rtc_uid: "agent_" + String(Date.now()),
        remote_rtc_uids: [req.body.uid], // Listen to the specified user
        enable_string_uid: true, // Enable string UIDs
        idle_timeout: 300, // 5 minutes timeout
        llm: {
          url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:streamGenerateContent?alt=sse&key=${geminiKey}`,
          system_messages: [systemMessage, ...historyMessages],
          max_history: 32,
          greeting_message:
            "Hello! I'm ACKAI, your AI lawyer specializing in human rights law in the Philippines. I can help you understand your rights, legal procedures, and available remedies. How may I assist you today?",
          failure_message:
            "I apologize for the technical difficulty. Please try restating your question, and I'll do my best to assist you.",
          params: {
            model: "gemini-2.0-flash-exp",
          },
          style: "gemini",
        },
      },
    };

    console.log("🎤 CONFIGURING AUDIO/VOICE:");
    // Configure voice input (STT) and output (TTS) with text transcripts
    const ttsKey = process.env.TTS_MINIMAX_KEY;
    const ttsGroupId = process.env.TTS_MINIMAX_GROUPID;
    if (ttsKey && ttsGroupId) {
      console.log("  ✅ TTS (Text-to-Speech): Minimax enabled");
      agoraBody.properties.tts = {
        vendor: "minimax",
        params: {
          key: ttsKey,
          group_id: ttsGroupId,
        },
      };
      console.log("  ✅ ASR (Speech-to-Text): Agora enabled");
      agoraBody.properties.asr = {
        vendor: "agora",
        language: "en-US",
      };
      console.log("  ✅ Text transcripts: Enabled");
      agoraBody.properties.enable_text = true;

      // Enable RTM for receiving text transcripts
      console.log("  ✅ RTM (Real-Time Messaging): Enabled");
      agoraBody.properties.advanced_features = {
        enable_rtm: true,
      };
    } else {
      console.log("  ❌ TTS/ASR DISABLED - Missing Minimax credentials");
    }

    console.log("📡 SENDING REQUEST TO AGORA...");
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(agoraBody),
    });

    console.log("📡 AGORA RESPONSE:");
    console.log("  Status:", response.status);
    console.log("  Headers:", Object.fromEntries(response.headers.entries()));

    const data = await response.text();
    console.log(
      "  Raw response:",
      data.substring(0, 500) + (data.length > 500 ? "..." : "")
    );

    try {
      // Parse Agora response and add conversationId
      const agoraResponse = JSON.parse(data);
      console.log("  ✅ Parsed response:");
      console.log("    Agent ID:", agoraResponse.agent_id);
      console.log("    Status:", agoraResponse.status);
      console.log("    Create timestamp:", agoraResponse.create_ts);

      const enhancedResponse = {
        ...agoraResponse,
        conversationId: conversationId,
      };

      console.log("🎉 AGENT CREATION SUCCESSFUL!");
      console.log("  Agent ID:", agoraResponse.agent_id);
      console.log("  Status:", agoraResponse.status);
      console.log("  Channel:", req.body.channel);

      return res.status(response.status).json(enhancedResponse);
    } catch (e) {
      console.error("❌ FAILED TO PARSE AGORA RESPONSE:", e.message);
      return res.status(response.status).send(data);
    }
  } catch (err) {
    console.error("💥 AGENT CREATION FAILED:", err);
    console.error("  Error details:", err.message);
    console.error("  Stack trace:", err.stack);
    res.status(500).json({ error: String(err) });
  }
});

// Proxy: stop (leave) Convo AI agent
app.post("/api/convo-ai/agents/:agentId/leave", async (req, res) => {
  try {
    const agentId = req.params.agentId;
    const appid = process.env.AGORA_APPID;
    const apiKey = process.env.AGORA_REST_KEY;
    const apiSecret = process.env.AGORA_REST_SECRET;
    if (!appid || !apiKey || !apiSecret) {
      return res
        .status(500)
        .json({ error: "Server misconfigured: missing Agora credentials" });
    }

    const url = `https://api.agora.io/api/conversational-ai-agent/v2/projects/${appid}/agents/${agentId}/leave`;
    const basic = Buffer.from(`${apiKey}:${apiSecret}`).toString("base64");

    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/json",
      },
    });

    const data = await response.text();
    const status = response.status;
    try {
      return res.status(status).json(JSON.parse(data));
    } catch (e) {
      return res.status(status).send(data);
    }
  } catch (err) {
    console.error("Proxy /api/convo-ai/leave error:", err);
    res.status(500).json({ error: String(err) });
  }
});

// Webhook endpoint to receive Agora Conversational AI events
app.post("/api/agora-webhook", async (req, res) => {
  console.log("📨 WEBHOOK RECEIVED FROM AGORA:");
  console.log("  Event Type:", req.body.eventType);
  console.log("  Notice ID:", req.body.noticeId);
  console.log("  Product ID:", req.body.productId);

  try {
    const { noticeId, productId, eventType, payload } = req.body;

    console.log("📨 Detailed webhook payload:");
    console.log("  Event Type:", eventType);
    console.log("  Payload:", JSON.stringify(payload, null, 2));

    // Event type 103: Dialogue history notification
    if (eventType === 103) {
      console.log("💬 DIALOGUE HISTORY EVENT RECEIVED:");
      const { channel_name, dialogue } = payload;
      console.log("  Channel:", channel_name);

      if (dialogue && dialogue.length > 0) {
        console.log("  Dialogue messages:", dialogue.length);
        console.log("  💬 Dialogue content:");

        dialogue.forEach((msg, index) => {
          console.log(`    [${index + 1}] ${msg.role}: ${msg.content}`);
          console.log(`        Timestamp: ${msg.timestamp}`);
        });

        // Store in global webhook dialogues for polling
        if (!global.webhookDialogues) {
          global.webhookDialogues = {};
        }
        global.webhookDialogues[channel_name] = dialogue;
        console.log("  ✅ Dialogue stored for channel:", channel_name);
      } else {
        console.log("  ⚠️ No dialogue messages in payload");
      }
    }

    // Event type 101: Agent joined
    if (eventType === 101) {
      console.log("✅ AGENT JOINED CHANNEL:");
      console.log("  Channel:", payload.channelName);
      console.log("  Agent details:", payload);
    }

    // Event type 102: Agent left
    if (eventType === 102) {
      console.log("👋 AGENT LEFT CHANNEL:");
      console.log("  Channel:", payload.channelName);
      console.log("  Reason:", payload);
    }

    // Event type 110: Agent error
    if (eventType === 110) {
      console.error("❌ AGENT ERROR:");
      console.error("  Error details:", payload);
    }

    console.log("✅ Webhook processed successfully");
    // Always respond with 200 OK within 10 seconds
    res.status(200).json({ success: true });
  } catch (err) {
    console.error("❌ WEBHOOK PROCESSING ERROR:", err);
    console.error("  Error details:", err.message);
    res.status(200).json({ success: false }); // Still return 200 to avoid retries
  }
});

// Get latest webhook dialogue for a channel
app.get("/api/webhook-dialogue/:channel", (req, res) => {
  const channel = req.params.channel;
  const dialogues = global.webhookDialogues || {};
  const dialogue = dialogues[channel] || [];

  res.json({ dialogue });
});

const server = app.listen(PORT, () => {
  const address = server.address();
  const actualPort =
    address && typeof address === "object" ? address.port : PORT || 3000;
  const URL = `http://localhost:${actualPort}`;
  console.info(`\n---------------------------------------\n`);
  console.info(`please visit: ${URL}`);
  console.info(`\n---------------------------------------\n`);
});
