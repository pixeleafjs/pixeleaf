export const narrowDisable = {
  meta: {
    type: "problem",
    schema: [],
    messages: { reason: "Use a line-specific rule name and explain the exception after --." },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          const text = comment.value.trim();
          if (
            /^eslint-disable\b/.test(text) &&
            !/^eslint-disable-(?:next-)?line\s+[\w@/.-]+(?:,\s*[\w@/.-]+)*\s+--\s+\S/.test(text)
          )
            context.report({ loc: comment.loc, messageId: "reason" });
        }
      },
    };
  },
};
