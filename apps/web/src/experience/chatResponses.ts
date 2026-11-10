export interface DemoResponse {
  heading: string;
  body: string;
  points: string[];
}

export function demoResponse(prompt: string): DemoResponse {
  const p = prompt.toLowerCase();
  if (/api|explain|five/.test(p)) {
    return {
      heading: "Think of an API as a helpful waiter.",
      body: "You tell the waiter what you want. They carry your request to the kitchen, then bring the answer back. An API does the same thing between two pieces of software.",
      points: ["Your app sends a request.", "Another service does the work.", "A structured response comes back."],
    };
  }
  if (/python|code|function/.test(p)) {
    return {
      heading: "Start small. Make it work. Then make it clear.",
      body: "Break the task into one input, one transformation, and one output. Keep the first version easy to test before adding more behavior.",
      points: ["Write one function with a clear purpose.", "Test an ordinary case and an empty input.", "Name the pieces around what they do."],
    };
  }
  if (/cache|llm|gpu|memory/.test(p)) {
    return {
      heading: "The bottleneck is often moving data.",
      body: "A language model reuses cached attention keys and values instead of recomputing earlier tokens. As a conversation grows, so does the cache. Memory bandwidth and cache size can become the limiting factors.",
      points: ["Longer contexts need more cache memory.", "Grouped-query attention shares cache entries.", "Measure memory pressure before optimizing compute."],
    };
  }
  if (/postgres|database|index/.test(p)) {
    return {
      heading: "An index is a shortcut with a maintenance cost.",
      body: "Start from the query you need to speed up. Index the columns used to filter or join, then inspect the query plan to see whether the database actually takes that shortcut.",
      points: ["Check the execution plan.", "Measure reads and writes together.", "Use concurrent builds when downtime is not an option."],
    };
  }
  return {
    heading: "A practical place to start.",
    body: `For "${prompt.slice(0, 140)}", focus on one useful outcome before adding complexity. Here is a simple way to turn the idea into something you can evaluate.`,
    points: ["Define what a successful first version does.", "Build the smallest complete version.", "Try it with a real example, then improve the rough edges."],
  };
}
