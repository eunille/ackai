import { useState, useEffect, useRef } from "react";
import AgoraRTC from "agora-rtc-sdk-ng";
import type {
  IAgoraRTCClient,
  IMicrophoneAudioTrack,
  IRemoteAudioTrack,
} from "agora-rtc-sdk-ng";
import "./VoiceCall.css";

const BACKEND_URL = "http://localhost:3000";

interface VoiceCallProps {
  authToken: string;
  conversationId: string | null;
  onEndCall: () => void;
}

interface Message {
  role: "user" | "model";
  content: string;
  timestamp: string;
}

function VoiceCall({ authToken, conversationId, onEndCall }: VoiceCallProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const [isConnected, setIsConnected] = useState(false);
  const [agentConnected, setAgentConnected] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [currentConvId, setCurrentConvId] = useState<string | null>(
    conversationId
  );
  const [currentChannel, setCurrentChannel] = useState<string | null>(null);

  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const localAudioTrackRef = useRef<IMicrophoneAudioTrack | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const webhookPollRef = useRef<number | null>(null);

  useEffect(() => {
    startConversation();
    return () => {
      cleanup();
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const startWebhookPolling = (channel: string) => {
    console.log("🔄 STARTING WEBHOOK POLLING for channel:", channel);
    // Poll for webhook dialogues every 2 seconds
    webhookPollRef.current = window.setInterval(async () => {
      try {
        const response = await fetch(`${BACKEND_URL}/api/webhook-dialogue/${channel}`);
        if (response.ok) {
          const data = await response.json();
          if (data.dialogue && data.dialogue.length > 0) {
            // Check for new messages that aren't already in our messages state
            const existingMessageContents = messages.map(m => m.content);
            
            data.dialogue.forEach((msg: any) => {
              const messageContent = `🤖 ${msg.content}`;
              if (!existingMessageContents.includes(messageContent)) {
                console.log("📨 WEBHOOK MESSAGE RECEIVED:");
                console.log("  Role:", msg.role);
                console.log("  Content:", msg.content);
                console.log("  Timestamp:", msg.timestamp);
                addMessage(`🤖 ${msg.content}`, "model");
                console.log("✅ Message added to chat");
              }
            });
          } else {
            console.log("🔄 Polling for webhook data... (no new messages yet)");
          }
        } else {
          console.log("🔄 Polling for webhook data... (endpoint not ready)");
        }
      } catch (error) {
        console.log("🔄 Polling for webhook data... (connection issue)");
      }
    }, 2000);
  };

  const stopWebhookPolling = () => {
    if (webhookPollRef.current) {
      clearInterval(webhookPollRef.current);
      webhookPollRef.current = null;
    }
  };

  const startConversation = async () => {
    console.log("🎯 STARTING CONVERSATION PROCESS");
    console.log("  Auth token present:", !!authToken);
    console.log("  Existing conversation ID:", conversationId);

    try {
      console.log("📡 STEP 1: Getting Agora config from backend...");
      // Get config
      const configResponse = await fetch(`${BACKEND_URL}/config`);
      if (!configResponse.ok) {
        console.error("❌ CONFIG FETCH FAILED:", configResponse.status, configResponse.statusText);
        throw new Error("Failed to get config");
      }
      const config = await configResponse.json();
      console.log("✅ Config received:");
      console.log("  App ID:", config.AGORA_APPID ? "Present" : "Missing");
      console.log("  Token:", config.AGORA_TOKEN ? "Present" : "Missing");

      console.log("🔢 STEP 2: Generating unique identifiers...");
      // Generate unique channel and uid with timestamp to avoid conflicts
      const timestamp = Date.now();
      const randomStr = Math.random().toString(36).substr(2, 9);
      const channel = `channel_${timestamp}_${randomStr}`;
      const uid = `user_${timestamp}`;

      // Generate new conversation ID each time to avoid conflicts
      const newConvId = `conv_${timestamp}_${randomStr}`;

      console.log("🆔 Generated IDs:");
      console.log("  Channel:", channel);
      console.log("  User UID:", uid);
      console.log("  Conversation ID:", newConvId);

      console.log("🤖 STEP 3: Creating AI agent on backend...");
      // Start conversation on backend
      const startResponse = await fetch(`${BACKEND_URL}/api/convo-ai/start`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          channel,
          uid,
          token: config.AGORA_TOKEN || null,
          conversationId: newConvId, // Always use new conversation ID
        }),
      });

      if (!startResponse.ok) {
        const errorData = await startResponse.json();
        console.error("❌ AGENT CREATION FAILED:", startResponse.status, errorData);
        throw new Error(errorData.error || "Failed to start conversation");
      }

      const startData = await startResponse.json();
      console.log("✅ Agent created successfully:");
      console.log("  Agent ID:", startData.agent_id);
      console.log("  Status:", startData.status);
      console.log("  Conversation ID:", startData.conversationId);

      setCurrentConvId(startData.conversationId);
      setAgentId(startData.agent_id);
      setCurrentChannel(channel); // Store the channel for polling

      console.log("🎧 STEP 4: Initializing Agora RTC client...");
      // Initialize Agora
      await initAgora(config.AGORA_APPID, channel, uid, config.AGORA_TOKEN);

      console.log("🔄 STEP 5: Starting webhook polling...");
      // Start polling for webhook dialogues
      startWebhookPolling(channel);

      console.log("🎉 CONVERSATION START COMPLETE!");
      setIsConnecting(false);
      setIsConnected(true);

    } catch (error) {
      console.error("💥 CONVERSATION START FAILED:", error);
      alert(
        `Failed to start conversation: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );
      onEndCall();
    }
  };

  const initAgora = async (
    appId: string,
    channel: string,
    uid: string,
    token: string | null
  ) => {
    console.log("🎧 AGORA INITIALIZATION START");
    console.log("  App ID:", appId);
    console.log("  Channel:", channel);
    console.log("  User UID:", uid);
    console.log("  Token:", token ? "Present" : "None");

    try {
      console.log("📡 Creating Agora RTC client...");
      const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
      clientRef.current = client;
      console.log("✅ Agora client created");

      console.log("🎧 Setting up event listeners...");

      // Handle connection state changes
      client.on("connection-state-change", (curState, prevState) => {
        console.log(`🔄 Connection state: ${prevState} → ${curState}`);
        if (curState === "DISCONNECTED" || curState === "DISCONNECTING") {
          console.log("❌ Connection lost");
          setIsConnected(false);
        } else if (curState === "CONNECTED") {
          console.log("✅ Successfully connected to Agora");
          setIsConnected(true);
        }
      });

      // Handle remote user joining
      client.on("user-joined", (user) => {
        console.log("🤝 REMOTE USER JOINED:");
        console.log("  UID:", user.uid);
        console.log("  This should be the AI agent!");
        setAgentConnected(true);
        addMessage(
          "AI Lawyer connected. You can start speaking or type your question.",
          "model"
        );
      });

      // Handle remote user publishing
      client.on("user-published", async (user, mediaType) => {
        console.log("📢 REMOTE USER PUBLISHING:");
        console.log("  UID:", user.uid);
        console.log("  Media type:", mediaType);

        try {
          console.log("📥 Subscribing to remote user...");
          await client.subscribe(user, mediaType);
          console.log("✅ Successfully subscribed");

          if (mediaType === "audio") {
            const remoteAudioTrack = user.audioTrack as IRemoteAudioTrack;
            console.log("🔊 Setting up remote audio playback...");
            remoteAudioTrack.play();
            console.log("✅ Remote audio playing - you should hear the AI!");
          }
        } catch (error) {
          console.error("❌ Subscription failed:", error);
        }
      });

      // Handle remote user unpublishing
      client.on("user-unpublished", (user, mediaType) => {
        console.log("🔇 REMOTE USER UNPUBLISHING:");
        console.log("  UID:", user.uid);
        console.log("  Media type:", mediaType);
      });

      // Handle remote user leaving
      client.on("user-left", (user, reason) => {
        console.log("👋 REMOTE USER LEFT:");
        console.log("  UID:", user.uid);
        console.log("  Reason:", reason);
      });

      // Handle errors
      client.on("exception", (event) => {
        console.error("🚨 AGORA EXCEPTION:", event);
      });

      // Handle stream messages (ASR transcripts, LLM responses) - FOR CONVERSATIONAL AI WITH RTM
      client.enableAudioVolumeIndicator();

      // Listen for volume indicators to show when agent is speaking
      client.on("volume-indicator", (volumes: any[]) => {
        volumes.forEach((volume) => {
          if (volume.level > 5) {
            console.log("🎤 VOLUME INDICATOR:");
            console.log("  UID:", volume.uid);
            console.log("  Level:", volume.level);
            if (volume.level > 10) {
              console.log("  💬 Someone is speaking!");
            }
          }
        });
      });

      console.log("🔗 Joining Agora channel...");
      await client.join(appId, channel, token, uid);
      console.log("✅ Successfully joined channel:", channel);

      console.log("🎙️ Creating microphone audio track...");
      const localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack();
      localAudioTrackRef.current = localAudioTrack;
      console.log("✅ Microphone track created");

      console.log("📤 Publishing local audio...");
      await client.publish([localAudioTrack]);
      console.log("✅ Local audio published successfully");

      console.log("ℹ️ SETUP COMPLETE:");
      console.log("  ✅ Connected to channel");
      console.log("  ✅ Microphone active");
      console.log("  ✅ Ready for conversation");
      console.log("  🔄 Waiting for AI agent to join...");
      console.log("  🔄 Webhook polling active");

    } catch (error) {
      console.error("💥 AGORA INITIALIZATION FAILED:", error);
      throw error;
    }
  };

  const addMessage = (content: string, role: "user" | "model") => {
    const newMessage: Message = {
      role,
      content,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, newMessage]);
  };

  const saveMessage = async (message: string, role: "user" | "model") => {
    if (!currentConvId) return;

    try {
      await fetch(`${BACKEND_URL}/api/save-message`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          conversationId: currentConvId,
          message,
          role,
        }),
      });
    } catch (error) {
      console.error("Save message error:", error);
    }
  };

  const sendTextMessage = async () => {
    if (!textInput.trim() || !clientRef.current) return;

    const text = textInput.trim();

    // Send via data stream or display directly (Agora Conversational AI handles via voice)
    try {
      // For now, just display and save - voice interaction is primary
      addMessage(text, "user");
      saveMessage(text, "user");
      setTextInput("");
    } catch (error) {
      console.error("Send message error:", error);
    }
  };

  const forceAIResponse = async () => {
    try {
      // Display a test message to simulate user input
      const testMessage =
        "Hello, can you help me with a legal question about Philippine human rights law?";

      // Display user message
      addMessage(testMessage, "user");
      saveMessage(testMessage, "user");

      // Add instruction message
      addMessage(
        "🎤 Now speak clearly into your microphone - the AI should respond with voice!",
        "model"
      );

      console.log("Test message displayed - AI should respond to voice input");
    } catch (error) {
      console.error("Force AI response error:", error);
      addMessage("⚠️ Error displaying test message", "model");
    }
  };

  const toggleMute = () => {
    if (localAudioTrackRef.current) {
      const newMutedState = !isMuted;
      localAudioTrackRef.current.setMuted(newMutedState);
      setIsMuted(newMutedState);
    }
  };

  const cleanup = async () => {
    stopWebhookPolling();
    
    if (clientRef.current) {
      await clientRef.current.leave();
      clientRef.current = null;
    }
    if (localAudioTrackRef.current) {
      localAudioTrackRef.current.close();
      localAudioTrackRef.current = null;
    }
  };

  const handleHangup = async () => {
    // Leave conversation on backend
    if (agentId) {
      try {
        await fetch(`${BACKEND_URL}/api/convo-ai/agents/${agentId}/leave`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });
      } catch (error) {
        console.error("Leave conversation error:", error);
      }
    }

    await cleanup();
    onEndCall();
  };

  return (
    <div className="voice-call-container">
      <div className="call-header">
        <h2>AI Lawyer Call</h2>
        {isConnecting && <span className="connecting">Connecting...</span>}
        {isConnected && !agentConnected && (
          <span className="connecting">Waiting for AI Lawyer...</span>
        )}
        {isConnected && agentConnected && (
          <span className="connected">AI Lawyer Connected - Speak Now! 
            <small style={{display: 'block', fontSize: '12px', marginTop: '4px'}}>
              🔄 Polling for AI responses...
            </small>
          </span>
        )}
      </div>

      <div className="messages-container">
        {messages.length === 0 && (
          <p className="no-messages">
            Start speaking or type a message to begin
          </p>
        )}
        {messages.map((msg, index) => (
          <div key={index} className={`message ${msg.role}`}>
            <div className="message-content">{msg.content}</div>
            <div className="message-time">
              {new Date(msg.timestamp).toLocaleTimeString()}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      <div className="text-input-container">
        <input
          type="text"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          onKeyPress={(e) => e.key === "Enter" && sendTextMessage()}
          placeholder="Type your message..."
          disabled={!isConnected}
        />
        <button
          onClick={sendTextMessage}
          disabled={!isConnected || !textInput.trim()}
        >
          Send
        </button>
      </div>

      <div className="call-controls">
        <button
          onClick={toggleMute}
          className={`control-btn ${isMuted ? "muted" : ""}`}
          disabled={!isConnected}
        >
          {isMuted ? "🔇 Unmute" : "🎤 Mute"}
        </button>
        <button
          onClick={forceAIResponse}
          className="force-response-btn"
          disabled={!isConnected || !agentConnected}
          title="Force AI to respond with a test message"
        >
          🤖 Force AI Response
        </button>
        <button onClick={handleHangup} className="hangup-btn">
          End Call
        </button>
      </div>
    </div>
  );
}

export default VoiceCall;
