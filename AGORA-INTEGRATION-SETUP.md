# Agora Conversational AI Integration Setup

## Overview

Your ACKAI application integrates with Agora Conversational AI to provide real-time voice-based legal assistance. This guide explains how the integration works and what you need to configure.

## How It Works

### Architecture

```
User speaks → Agora ASR → Gemini 2.0 Flash → Agora TTS → User hears response
                ↓              ↓                  ↓
            Transcript     AI Response        Voice Audio
                ↓              ↓                  ↓
         (via RTM/Webhook) (via RTM/Webhook) (auto-plays)
```

### Key Components

1. **Backend (server.js)**

   - Creates Agora Conversational AI agents
   - Configures Gemini 2.0 Flash as the LLM
   - Configures Minimax for TTS (text-to-speech)
   - Enables RTM for receiving transcripts
   - Handles webhook notifications

2. **Frontend (VoiceCall.tsx)**
   - Connects to Agora RTC channel
   - Publishes user's microphone audio
   - Subscribes to AI agent's audio responses
   - Voice plays automatically through remote audio track

## Configuration Required

### 1. Agora Console Setup

To receive conversation transcripts, you MUST configure webhooks in Agora Console:

1. **Login to Agora Console**: https://console.agora.io
2. **Navigate to**: Projects → Your Project → All Features → Notifications
3. **Select Service**: Conversational AI Engine
4. **Subscribe to Events**:

   - ☑ Event 103: Dialogue history notification
   - ☑ Event 101: Agent joined (optional)
   - ☑ Event 102: Agent left (optional)
   - ☑ Event 110: Agent error (optional)

5. **Configure Webhook URL**:

   ```
   Production: https://your-domain.com/api/agora-webhook
   Development: Use ngrok to expose localhost
   ```

6. **Webhook Setup for Development**:

   ```bash
   # Install ngrok
   npm install -g ngrok

   # Start your backend
   npm start

   # In another terminal, expose port 3000
   ngrok http 3000

   # Copy the HTTPS URL (e.g., https://abc123.ngrok.io)
   # In Agora Console, set webhook to: https://abc123.ngrok.io/api/agora-webhook
   ```

### 2. Environment Variables

Ensure your `.env` file has:

```env
# Agora Credentials
AGORA_APPID=your_app_id
AGORA_REST_KEY=your_customer_id
AGORA_REST_SECRET=your_customer_secret
AGORA_TOKEN=  # Optional for development

# Gemini AI
GEMINI_KEY=your_gemini_api_key

# Text-to-Speech (Minimax)
TTS_MINIMAX_KEY=your_minimax_key
TTS_MINIMAX_GROUPID=your_minimax_group_id

# JWT Secret
JWT_SECRET=your_jwt_secret

# AWS DynamoDB
AWS_ACCESS_KEY_ID=your_aws_access_key
AWS_SECRET_ACCESS_KEY=your_aws_secret_key
AWS_REGION=us-east-1
```

## Message Flow

### What Happens When User Speaks

1. **User speaks** into microphone
2. **Agora ASR** converts speech to text
3. **Gemini 2.0 Flash** generates legal advice response
4. **Agora TTS** converts text to speech
5. **Frontend** automatically plays voice response

### How to Get Transcripts

**Currently**: Voice responses work automatically, but text transcripts require webhook setup.

**Without Webhooks**: You won't see text in the chat UI, but voice still works.

**With Webhooks**: Event 103 sends dialogue history containing:

```json
{
  "eventType": 103,
  "payload": {
    "channel_name": "your_channel",
    "dialogue": [
      {
        "role": "user",
        "content": "What are my rights if arrested?",
        "timestamp": 1732714800000
      },
      {
        "role": "assistant",
        "content": "**Your Rights When Arrested in the Philippines**...",
        "timestamp": 1732714805000
      }
    ]
  }
}
```

## Testing the Integration

### 1. Test Voice Only (No Webhook Required)

```bash
# Start backend
cd C:\Users\Eunille Jan Apo\Desktop\grayone-projects\aws-hackaton-1
npm start

# Start frontend (in another terminal)
cd frontend
npm run dev

# Open browser to http://localhost:5173
# Click "Start Call" and speak
# You should hear AI voice responses
```

### 2. Test with Webhooks (For Text Transcripts)

```bash
# Terminal 1: Start backend
npm start

# Terminal 2: Start ngrok
ngrok http 3000

# Terminal 3: Start frontend
cd frontend
npm run dev

# Configure webhook in Agora Console with ngrok URL
# Start call and speak
# Check backend console for webhook events
```

### Expected Console Output

**Backend (with webhooks)**:

```
📨 Webhook received:
  Event Type: 103
  Payload: { channel_name: 'test_channel', dialogue: [...] }
💬 Dialogue history: [...]
  user: What are my rights if arrested?
  assistant: **Your Rights When Arrested in the Philippines**...
```

**Frontend**:

```
✅ Agora client configured for Conversational AI
🎤 User speaking: user_123 level: 45
ℹ️ Note: With RTM enabled, AI transcripts come via webhooks
ℹ️ Voice responses play automatically through the agent's audio track
```

## Troubleshooting

### Problem: Can't hear AI voice

**Solution**:

- Check browser console for errors
- Ensure you're subscribed to remote audio
- Check audio permissions in browser
- Verify Minimax TTS credentials

### Problem: No text transcripts in UI

**Solution**:

- This is expected without webhook setup
- Voice still works fine
- To get transcripts, configure webhooks in Agora Console
- Use ngrok for local development

### Problem: Webhook not receiving events

**Solution**:

- Verify webhook URL is correct in Agora Console
- Check webhook endpoint returns 200 OK within 10 seconds
- Verify ngrok is running if using localhost
- Check Agora Console for webhook health status

### Problem: AI not responding

**Solution**:

- Check Gemini API key is valid
- Verify agent creation succeeded (check backend logs)
- Ensure RTM is enabled (`advanced_features.enable_rtm: true`)
- Check network connection

## API Reference

### Backend Endpoints

**POST /api/convo-ai/start**

- Creates and starts AI agent
- Returns: `{ agent_id, conversationId, status }`

**POST /api/agora-webhook**

- Receives Agora events
- Handles event types 101, 102, 103, 110

**POST /api/save-message**

- Saves message to DynamoDB
- Requires authentication

### Agora Events

| Event | Description                                 |
| ----- | ------------------------------------------- |
| 101   | Agent joined channel                        |
| 102   | Agent left channel                          |
| 103   | **Dialogue history** (contains transcripts) |
| 110   | Agent error                                 |

## Next Steps

1. **For Development**: Use the current setup - voice works without webhooks
2. **For Production**:
   - Set up proper webhook endpoint (not ngrok)
   - Configure webhook in Agora Console
   - Implement real-time updates (Socket.IO/WebSockets)
   - Display transcripts in chat UI

## Resources

- [Agora Conversational AI Docs](https://docs.agora.io/en/conversational-ai/overview/product-overview)
- [Webhook Events Reference](https://docs.agora.io/en/conversational-ai/develop/event-types)
- [Gemini API Docs](https://ai.google.dev/docs)
- [Minimax TTS Docs](https://platform.minimax.chat/)

## Support

For issues or questions:

1. Check Agora Console for agent status
2. Review backend logs for errors
3. Test with Agora's demo first
4. Contact Agora support if needed
