import { useState, useEffect } from 'react';
import './Conversations.css';

const BACKEND_URL = 'http://localhost:3000';

interface ConversationsProps {
  authToken: string;
  onStartCall: (conversationId: string) => void;
}

interface Conversation {
  conversationId: string;
  name: string;
  messageCount: number;
  lastUpdated: string;
  lastMessage: string;
}

function Conversations({ authToken, onStartCall }: ConversationsProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadConversations();
  }, []);

  const loadConversations = async () => {
    try {
      const response = await fetch(`${BACKEND_URL}/api/conversations`, {
        headers: {
          'Authorization': `Bearer ${authToken}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setConversations(data.conversations || []);
      }
    } catch (error) {
      console.error('Failed to load conversations:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleNewConversation = () => {
    // Generate new conversation ID
    const newConversationId = `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    onStartCall(newConversationId);
  };

  const handleSelectConversation = (conversationId: string) => {
    onStartCall(conversationId);
  };

  return (
    <div className="conversations-container">
      <div className="conversations-header">
        <h2>Your Conversations</h2>
        <button onClick={handleNewConversation} className="new-conversation-btn">
          Start New Call
        </button>
      </div>

      {loading ? (
        <p>Loading conversations...</p>
      ) : conversations.length === 0 ? (
        <div className="no-conversations">
          <p>No conversations yet</p>
          <p>Click "Start New Call" to talk with the AI Lawyer</p>
        </div>
      ) : (
        <ul className="conversations-list">
          {conversations.map((conv) => (
            <li
              key={conv.conversationId}
              onClick={() => handleSelectConversation(conv.conversationId)}
              className="conversation-item"
            >
              <div className="conversation-name">{conv.name}</div>
              <div className="conversation-meta">
                <span>{conv.messageCount} messages</span>
                <span>{new Date(conv.lastUpdated).toLocaleDateString()}</span>
              </div>
              {conv.lastMessage && (
                <div className="conversation-preview">{conv.lastMessage}</div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default Conversations;
