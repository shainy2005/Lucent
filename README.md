LUCENT - AI-Powered Document Research Application
Understand your documents. Find insights. Learn smarter.
Lucent is a local-first, AI-powered document research application designed to make reading, exploring, and understanding PDF documents easier and more efficient.
It allows users to upload documents, ask questions in natural language, retrieve relevant information, generate structured summaries, and explore document content through interactive study tools.
Built with React, TypeScript, Python, FastAPI, SQLite, and Ollama, Lucent combines document processing and Retrieval-Augmented Generation (RAG) to provide context-aware responses grounded in uploaded documents.

Overview
Working with lengthy documents often requires significant time and effort to locate important information, understand complex topics, and extract meaningful insights.
Lucent addresses this challenge by providing an integrated workspace where users can interact with their documents instead of manually searching through every page.
The application focuses on document-grounded answers, readable summaries, source references, and a smooth user experience.

Key Features
1. Document Management
Upload and manage PDF documents.
Maintain a personal document library.
Select specific documents for research and interaction.
View document information and manage uploaded files.

2. AI-Powered Question Answering
Ask questions about uploaded documents using natural language.
Retrieve relevant passages to provide context-aware answers.
Generate responses grounded in document content.
Display source references to help users verify information.

3. Intelligent Summarization
Generate structured summaries of uploaded documents.
Create concise, readable summaries based on user requirements.
Highlight important concepts and key information.
Support different summary preferences and levels of detail.

4. Document Search and Comparison
Search for relevant information across selected documents.
Retrieve useful passages based on user queries.
Compare information across documents to identify similarities and differences.

5. Interactive Study Tools
Generate practice quizzes based on document content.
Create flashcards for learning and revision.
Explore document information through structured study experiences.

6. User Experience and Customization
Clean, modern dashboard and document workspace.
Multiple interface themes, including light and dark modes.
Persistent user preferences.
Responsive interface with smooth interactions and animations.

7. Local-First AI Processing
Uses locally running AI models through Ollama.
Keeps document processing within the local application environment.
Uses SQLite for application data storage.

How Lucent Works
Lucent follows a document-processing and retrieval-based workflow.
Document Upload: Users upload PDF documents through the application.
Text Extraction: The backend extracts readable text from uploaded documents.
Text Processing: Extracted content is divided into smaller passages for efficient retrieval.
Embedding Generation: Text embeddings are generated using a local embedding model.
Information Retrieval: Relevant passages are retrieved based on the user's query.
AI Response Generation: Retrieved context is supplied to the language model to generate document-grounded responses.
Source References: Relevant document references are presented alongside responses.

Architecture

              USER
                |
                v
       REACT + TYPESCRIPT
          FRONTEND
                |
                v
          FASTAPI
          BACKEND
                |
       +--------+---------+
       |                  |
       v                  v
 DOCUMENT PROCESSING   SQLITE
       |
       v
 TEXT EXTRACTION
       |
       v
 PASSAGE PROCESSING
       |
       v
 LOCAL EMBEDDINGS
       |
       v
 RELEVANT INFORMATION
       |
       v
 OLLAMA - LLM
       |
       v
 GROUNDED ANSWERS
       |
       v
 CITATIONS & RESULTS

Technology Stack
Category
Technologies
Frontend
React, TypeScript, Vite

Backend
Python, FastAPI

Database
SQLite

AI / LLM
Ollama, Llama 3.2

Embeddings
Nomic Embed Text

AI Architecture
Retrieval-Augmented Generation (RAG)

Testing
Pytest, JavaScript testing

Development Tools
Git, GitHub, VS Code
Project Structure

Lucent/
│
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── db/
│   │   ├── providers/
│   │   ├── schemas/
│   │   ├── security/
│   │   └── services/
│   │
│   ├── tests/
│   ├── requirements.txt
│   └── pytest.ini
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── lib/
│   │   ├── pages/
│   │   ├── state/
│   │   └── ui/
│   │
│   ├── tests/
│   ├── package.json
│   └── vite.config.ts
│
├── .gitignore
├── PROJECT_STATUS.md
└── README.md

Getting Started
Prerequisites
Make sure the following tools are installed:
Python 3.11 or later
Node.js and npm
Git
Ollama

1. Clone the Repository
git clone https://github.com/shainy2005/Lucent.git
cd Lucent

2. Set Up the Backend
Navigate to the backend directory:
cd backend
Create a Python virtual environment:
python -m venv .venv
Activate it on Windows PowerShell:
.\.venv\Scripts\Activate.ps1

Install dependencies:
pip install -r requirements.txt
Start the backend server:
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
The backend API will be available at:
http://127.0.0.1:8001
API documentation:
http://127.0.0.1:8001/docs

3. Set Up the Frontend
Open another terminal and navigate to the frontend directory
cd frontend
Install dependencies:
npm install
Start the development server:
npm run dev
Open the local URL displayed in your terminal to access Lucent.

4. Set Up Ollama
Install Ollama and download the required models:
ollama pull llama3.2:3b
ollama pull nomic-embed-text

Make sure Ollama is running before using the AI-powered features.

Note: Review the provided .env.example files and configure any required local environment variables before starting the application.

Privacy and Data Handling
Lucent follows a local-first design approach.
AI inference is performed using locally running Ollama models.
Uploaded document data is stored in the application's local environment.
SQLite is used for application data persistence.
Document content is not intentionally sent to external AI model APIs.
Actual data handling depends on the local configuration and environment.

Future Improvements
Potential areas for further development include:
Support for additional document formats.
Improved retrieval accuracy and response evaluation.
Advanced document organization and filtering.
More customizable learning and revision workflows.
Performance and usability improvements.

Project Status
Active Development

Lucent is an evolving personal software project. Features and improvements are being developed and refined continuously.

Author
Shainy Barigala

GitHub: @shainy2005

Lucent — Making document research simpler, smarter, and more accessible.
