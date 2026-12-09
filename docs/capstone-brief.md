# AI Engineering Capstone

The brief for the capstone project, as set by the course. Markavi is the chosen project; see [How this project maps to the brief](#how-this-project-maps-to-the-brief) in the README.

## Objective

Combine all the AI engineering knowledge gained in the course and apply it in a single project.

- Deepen knowledge of frameworks, tools, and techniques such as OpenRouter, LangChain, and RAG.
- Gain hands-on experience with tools like Streamlit, ChromaDB, and vector databases.
- Practise creating a full-scale AI application.
- Prepare for roles in AI/ML or as technical startup founders.

## Example cases

Use the examples below or develop your own business idea or project. Use your domain knowledge to shape the project. If you are unsure whether your idea meets the capstone requirements, discuss it with your JTL/STL.

### Case 1: Retrieval-Augmented Generation (RAG)-powered knowledge assistant

**Objective:** Build a knowledge assistant that retrieves relevant data from external sources to provide precise and contextualised answers.

**Key tools:** LangChain, ChromaDB, OpenRouter, Streamlit.

**Steps:**

- **Data preparation:** choose a dataset (e.g. company FAQs, product manuals, or educational content). Process and embed the data using tools like OpenAI embeddings or Hugging Face.
- **Vector database integration:** set up a vector database (e.g. ChromaDB) to store and retrieve embeddings.
- **LangChain RAG:** create a chain combining retrieval and generation to build the assistant.
- **Interactive UI:** use Streamlit to develop a user interface.
- **Testing and optimisation:** test the assistant's responses for accuracy and efficiency.
- **Security assessment:** document security considerations, including data privacy, access control, and prompt injection.

**Outcome:** A working knowledge assistant with a demo showing retrieval and generation.

### Case 2: AI agent for task automation

**Objective:** Develop an AI agent capable of automating complex workflows such as data analysis, report generation, or customer support.

**Key tools:** LangChain, Python/JavaScript, OpenRouter, external APIs.

**Steps:**

- **Agent design:** define the agent's purpose and capabilities (e.g. analysing sales data, generating summaries).
- **Tool integration:** equip the agent with tools such as API calls, database queries, or web scraping.
- **Agent execution:** implement features like long-term memory, code execution, or multi-step reasoning.
- **Interactive prototyping:** build a prototype using Streamlit or another interface for live interaction.
- **Evaluation:** assess the agent's accuracy and responsiveness through user testing.
- **Documentation:** provide a report detailing functionality and security considerations.

**Outcome:** An AI agent that automates tasks using an LLM.

### Case 3: Smart document search system

**Objective:** Build a tool for efficiently searching large sets of documents, such as legal contracts, research papers, or technical manuals.

**Key tools:** LangChain, vector databases (e.g. ChromaDB, Pinecone), PDF/HTML loaders.

**Steps:**

- **Document ingestion:** load and preprocess documents into a vector database.
- **Search and retrieval:** implement a semantic search system using embeddings and vector similarity queries.
- **Contextual responses:** use an LLM to generate context-aware responses or summaries based on retrieved documents.
- **User interface:** develop an interface to upload documents and query the system.

**Outcome:** A search system for professionals to find and summarise information from large document collections.

### Case 4: Multimodal AI application

**Objective:** Develop an AI application combining text and image processing capabilities.

**Key tools:** Nano Banana via OpenRouter, Whisper, LangChain.

**Steps:**

- **Image and text analysis:** allow users to upload images and generate captions or extract metadata.
- **Cross-modal search:** build a system to retrieve relevant images or text based on user queries.
- **Generative features:** enable users to generate images from descriptions or vice versa.
- **Interactive application:** develop a user interface integrating text and image functionalities.

**Outcome:** A multimodal AI application that combines text and image capabilities.

### Case 5: Agent harness for multi-step tasks

An [agent harness](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) is the software around an LLM that manages its tools, context, saved state, and execution. It lets an agent work through a task, check progress, and continue after an interruption.

**Objective:** Build a reusable harness and demonstrate it on one domain workflow, such as research, document processing, or coding. Keep the workflow narrow enough to test thoroughly.

**Key tools:** Python, OpenRouter, SQLite or JSON files for saved state.

**Steps:**

- **Define the workflow:** choose a task requiring several tool calls. Define its inputs, expected outputs, and checks for successful completion.
- **Build the execution loop:** use a model with [tool-calling support](https://openrouter.ai/docs/guides/features/tool-calling) through OpenRouter. Send the task and available tools to the model, execute valid tool requests, and return results until the task finishes or a limit is reached.
- **Save progress and resume:** save completed steps, tool results, and pending work at checkpoints. Restore the context needed to continue an interrupted run without repeating completed actions.
- **Control execution:** restrict allowed tools and validate their arguments. Require user approval for consequential actions, such as sending messages or changing external records. Set maximum steps, time, cost, and retry counts.
- **Record and evaluate runs:** record a trace of model requests, tool calls, results, and errors. Test a small task set, including failed tools and interrupted runs. Compare completion rate, cost, and recovery behaviour against a simple agent loop without checkpoints.

**Outcome:** A working harness demonstrated on your chosen workflow, with resumable execution, inspectable traces, and measured results explaining its strengths and limitations.

## Showcase your AI engineering knowledge

During the review, you are expected to answer questions across the following topics and explain your architecture decisions, trade-offs, and results:

- **Deployment:** where the application runs, how it is configured and its secrets managed, how updates are released, and how failures are handled.
- **AI evaluations:** how representative test tasks are chosen, what success criteria are, and how it is checked that changes do not reduce quality on previously passing tasks. Show eval results for the core AI functionality, and how they were used to improve it.
- **LLM observability:** how model requests, tool calls, latency, token usage, and cost are recorded and inspected to diagnose problems.
- **AI safeguards:** how inputs and outputs are validated, how access and tool permissions are controlled, how sensitive data is protected, and how prompt injection (untrusted content that tries to redirect the model) is addressed.
- **Agentic workflows:** how tools, saved state, retries, execution limits, and human oversight support tasks involving multiple steps.
- **Agentic coding techniques:** how AGENTS.md instructions, planning, codebase exploration, reusable agent skills, and code review guide coding agents, and how generated code is verified and kept aligned with project requirements.

You don't need to implement every topic. Implement the ones relevant to your project, and be ready to explain the others. The exception is AI evaluations: the capstone must include them.

Implement the features relevant to your chosen project and bring evidence from working runs, such as evaluation results, logs, and failure tests. Be ready to explain which approaches you used, what you learnt, and their limitations. For topics that do not require implementation in your project, explain their relevance and why you chose that scope.

## Evaluation criteria

The reviewer scores each criterion separately. The percentages are rounded shares of the final score.

| Area | What the reviewer checks | Approx. weight |
|---|---|---|
| Application and functionality | Completeness and functionality of the project. | 20% |
| Application and functionality | User interface and interaction quality (if applicable). | 13% |
| Application and functionality | Clear explanation of purpose, implementation, and impact. A concise README.md paragraph explains the goal, the problem solved, and how the project works. | 7% |
| AI engineering techniques | Effective use and understanding of frameworks and tools (e.g. LangChain, Claude Code, OpenRouter). | 13% |
| AI engineering techniques | Best practices applied in AI engineering and application design. | 13% |
| AI engineering techniques | Effective use of evals for optimising and ensuring the reliability of core AI functionalities. | 13% |
| Security and quality | Awareness of security, privacy, and quality considerations in AI application development. | 13% |
| Showcase submission (optional) | Upload before the review and include the link in your README.md. | 7% |

## Capstone showcase

Uploading the project to showcase.turingcollege.com is optional and counts for a small part of the final score. If you upload it, do so before booking the review and include the link in the project's README.md.

- The showcase entry must reflect the current state of the project. If you update the project, including after a resit, update the showcase entry.
- Include the link near the top of the README.md.
- Project presentations are optional but recommended. Format: 10 minutes to present, then 5 minutes for questions. Structure the presentation around six points: the problem, your solution (architecture, models, key tools), the data, evaluation (metrics and results), challenges (the hardest technical problem and how it was solved), and what is next.

## Submission and scheduling a project review

To submit the capstone and let the reviewer see the work beforehand, use the GitHub repository created for the course. The course materials on completing a sprint, submitting a project and scheduling reviews are on the Turing College intranet.
