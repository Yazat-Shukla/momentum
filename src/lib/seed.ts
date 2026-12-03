import type { AppSettings, LearningModule } from '../types';
import { localDateKey } from './date';

export const initialSettings: AppSettings = {
  leetcodeProfile: 'https://leetcode.com/u/Yazat_Shukla/',
  dailyTarget: 3,
  trackingStart: localDateKey(),
};

// Resume-derived skill areas, converted into editable learning modules.
// Python Advanced is the user's explicitly stated current position.
export const initialModules: LearningModule[] = [
  { id: 'python-advanced', title: 'Python Advanced', category: 'Programming', description: 'Continue the advanced Python material you are currently studying.', status: 'in_progress', position: 1 },
  { id: 'numpy-pandas', title: 'NumPy & Pandas', category: 'Data Libraries', description: 'Work with arrays, dataframes, cleaning and data manipulation.', status: 'not_started', position: 2 },
  { id: 'sql-basics', title: 'SQL Basics', category: 'Databases', description: 'Build confidence with querying and relational data.', status: 'not_started', position: 3 },
  { id: 'ml-foundations', title: 'Machine Learning Foundations', category: 'Machine Learning', description: 'Supervised and unsupervised learning; regression, classification and clustering.', status: 'not_started', position: 4 },
  { id: 'feature-evaluation', title: 'Feature Engineering & Model Evaluation', category: 'Machine Learning', description: 'Feature preparation, model evaluation and standard metrics.', status: 'not_started', position: 5 },
  { id: 'llm-fundamentals', title: 'LLM Fundamentals', category: 'Generative AI', description: 'Understand large language model concepts and capabilities.', status: 'not_started', position: 6 },
  { id: 'prompt-engineering', title: 'Prompt Engineering', category: 'Generative AI', description: 'Design, test and refine prompts for reliable outputs.', status: 'not_started', position: 7 },
  { id: 'llm-apis', title: 'LLM APIs', category: 'Generative AI', description: 'Use OpenAI and open-source model APIs in applications.', status: 'not_started', position: 8 },
  { id: 'vector-databases', title: 'Vector Databases', category: 'Generative AI', description: 'Explore FAISS and ChromaDB for vector search.', status: 'not_started', position: 9 },
  { id: 'rag', title: 'Retrieval-Augmented Generation (RAG)', category: 'Generative AI', description: 'Build retrieval and context-grounded generation pipelines.', status: 'not_started', position: 10 },
  { id: 'fastapi', title: 'FastAPI', category: 'Backend Development', description: 'Expose ML and GenAI functionality through backend APIs.', status: 'not_started', position: 11 },
  { id: 'langchain', title: 'LangChain', category: 'GenAI Frameworks', description: 'Build LLM application workflows with LangChain.', status: 'not_started', position: 12 },
  { id: 'argo-workflows', title: 'Argo Workflows', category: 'MLOps & Workflow', description: 'Learn the basics of workflow orchestration.', status: 'not_started', position: 13 },
  { id: 'dev-tools', title: 'Developer Tools', category: 'Tools', description: 'Git & GitHub, VS Code, Jupyter Notebook and Linux basics.', status: 'not_started', position: 14 },
  { id: 'scikit-learn', title: 'Scikit-learn', category: 'ML Libraries', description: 'Apply common machine-learning algorithms and evaluation workflows.', status: 'not_started', position: 15 },
];

const defaultSubtopics: Record<string, string[]> = {
  'python-advanced': ['Decorators and closures', 'Generators and iterators', 'Context managers', 'Async and await', 'Typing and data classes'],
  'numpy-pandas': ['NumPy arrays and broadcasting', 'Pandas indexing and filtering', 'Missing-value handling', 'GroupBy and aggregation', 'Merge and reshape operations'],
  'sql-basics': ['SELECT and filtering', 'JOIN operations', 'GROUP BY and aggregates', 'Subqueries and CTEs', 'Window functions'],
  'ml-foundations': ['Supervised vs unsupervised learning', 'Linear and logistic regression', 'Classification algorithms', 'Clustering methods', 'Train and validation splits'],
  'feature-evaluation': ['Data preprocessing', 'Feature encoding and scaling', 'Feature selection', 'Cross-validation', 'Classification and regression metrics'],
  'llm-fundamentals': ['Tokens and tokenization', 'Embeddings', 'Attention and transformers', 'Context windows', 'Inference parameters'],
  'prompt-engineering': ['Clear task instructions', 'Few-shot prompting', 'Structured output', 'Prompt evaluation', 'Prompt injection awareness'],
  'llm-apis': ['API keys and environment variables', 'Chat completion requests', 'Streaming responses', 'Tool calling', 'Error handling and retries'],
  'vector-databases': ['Embedding generation', 'Vector similarity', 'FAISS indexing', 'Chroma collections', 'Metadata filtering'],
  'rag': ['Document loading', 'Chunking strategies', 'Embedding and indexing', 'Retriever configuration', 'RAG evaluation'],
  'fastapi': ['Path and query parameters', 'Request and response models', 'Dependency injection', 'Validation and errors', 'Testing API routes'],
  'langchain': ['Models and prompts', 'Output parsers', 'Chains and runnables', 'Retrievers', 'Tool calling and agents'],
  'argo-workflows': ['Workflow and template concepts', 'DAG dependencies', 'Artifacts and parameters', 'Retries and timeouts'],
  'dev-tools': ['Git branching and commits', 'GitHub pull requests', 'VS Code debugging', 'Jupyter workflow', 'Linux process and file tools'],
  'scikit-learn': ['Estimator API', 'Preprocessing pipelines', 'Model fitting and prediction', 'Model selection', 'Metrics and validation'],
};

for (const module of initialModules) {
  module.subtopics = (defaultSubtopics[module.id] ?? []).map((title, index) => ({
    id: `${module.id}-subtopic-${index + 1}`,
    title,
    completed: false,
  }));
  module.resources = [];
}
