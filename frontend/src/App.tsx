import { useState } from "react";
import Auth from "./components/Auth";
import Conversations from "./components/Conversations";
import VoiceCall from "./components/VoiceCall";
import "./App.css";

function App() {
  const [authToken, setAuthToken] = useState<string | null>(
    localStorage.getItem("authToken")
  );
  const [currentConversationId, setCurrentConversationId] = useState<
    string | null
  >(null);
  const [isInCall, setIsInCall] = useState(false);

  const handleLogin = (token: string) => {
    localStorage.setItem("authToken", token);
    setAuthToken(token);
  };

  const handleLogout = () => {
    localStorage.removeItem("authToken");
    setAuthToken(null);
    setCurrentConversationId(null);
    setIsInCall(false);
  };

  const handleStartCall = (conversationId: string) => {
    setCurrentConversationId(conversationId);
    setIsInCall(true);
  };

  const handleEndCall = () => {
    setIsInCall(false);
    setCurrentConversationId(null);
  };

  if (!authToken) {
    return <Auth onLogin={handleLogin} />;
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>ACKAI - AI Lawyer Assistant</h1>
        <button onClick={handleLogout} className="logout-btn">
          Logout
        </button>
      </header>

      <div className="app-content">
        {isInCall ? (
          <VoiceCall
            authToken={authToken}
            conversationId={currentConversationId}
            onEndCall={handleEndCall}
          />
        ) : (
          <Conversations authToken={authToken} onStartCall={handleStartCall} />
        )}
      </div>
    </div>
  );
}

export default App;
