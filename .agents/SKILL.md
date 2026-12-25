
---
name: clean-code
description: Enforces clean, readable, maintainable, and self-documenting code using simple naming, SOLID principles, guard clauses, reusable components, and explicit error handling. Apply whenever writing, modifying, refactoring, or reviewing code.
---

# Clean Code Standards

Write code for humans first and machines second. Another developer
should be able to understand what the code does and why it exists
without unnecessary mental effort.

## 1. Naming Conventions

- Use simple, descriptive, and commonly understood English words.
- Names must communicate purpose, not implementation complexity.
- Name functions using verbs that describe their actions.
- Name boolean variables using prefixes such as is, has, can, or should.
- Include units where applicable, such as timeoutMs or retryCount.
- Avoid obscure terminology, unnecessary abbreviations, generic names,
  and artificially sophisticated naming.
- Follow the language's existing naming conventions.

Prefer:
- getUserById
- checkUrlOwnership
- validateRequestBody
- saveVerificationToken
- isPaymentSuccessful

Avoid:
- processData
- handleStuff
- executeOperation
- performIdentityReconciliation
- obj, tmp, val, res2

## 2. SOLID Design Principles

Follow SOLID principles pragmatically:

- Single Responsibility: Each function, class, and module should have
  one clearly defined responsibility.
- Open/Closed: Make functionality extensible without unnecessarily
  modifying stable code.
- Liskov Substitution: Implementations must honor their shared contracts.
- Interface Segregation: Keep interfaces focused on actual requirements.
- Dependency Inversion: Separate business logic from infrastructure
  dependencies where doing so improves maintainability and testability.

Do not introduce unnecessary interfaces, classes, factories, or design
patterns merely to satisfy SOLID principles.

## 3. Early Returns and Guard Clauses

- Validate inputs and handle invalid states at the beginning of functions.
- Handle edge cases before executing the main business logic.
- Prefer early returns and early throws over deeply nested conditions.
- Avoid unnecessary else blocks after return or throw statements.
- Keep the successful execution path as straight and readable as possible.
- Preserve required cleanup, transaction, and resource-handling behavior.

## 4. Functions and Code Structure

- Each function should perform one clearly identifiable task.
- Keep functions focused and reasonably small without enforcing
  arbitrary line limits.
- Arrange operations in a logical, top-to-bottom sequence.
- Separate business logic, validation, data access, and response handling
  where appropriate.
- Avoid functions with too many parameters.
- Avoid complex one-liners, nested ternaries, and overly clever syntax.
- Prefer explicit, readable operations over concise but confusing code.
- Avoid unnecessary wrapper functions that add no meaningful behavior.
- Keep related logic together to minimize unnecessary navigation
  between files.

## 5. Code Reusability

- Search the existing codebase before implementing new functionality.
- Reuse existing functions, utilities, services, and components
  whenever their behavior matches the requirement.
- Extract genuinely repeated business logic into reusable functions.
- Do not duplicate validation, configuration, or error-handling logic.
- Avoid premature abstraction and unnecessary generalization.
- Do not force code reuse between unrelated business concepts.

Follow DRY, KISS, and YAGNI principles.

## 6. Explicit Error Handling

- Never silently swallow errors.
- Handle expected failures explicitly.
- Provide meaningful and actionable error messages.
- Preserve the original error context when wrapping errors.
- Log failures at the appropriate application boundary.
- Avoid duplicate logging of the same error across multiple layers.
- Use the project's existing logger and error-handling mechanisms.
- Never expose secrets or sensitive information in logs or responses.
- Do not introduce fallback values that hide unexpected failures.
- Only catch errors when they can be handled, recovered from,
  contextualized, or reported meaningfully.

## 7. Self-Documenting Code

- Write code clear enough that explanatory comments are unnecessary.
- Use descriptive names to communicate the purpose of each operation.
- Comments should explain WHY a non-obvious decision, constraint,
  trade-off, or workaround exists, not WHAT the code does.
- Avoid redundant comments that simply repeat the code.
- Keep necessary documentation for public APIs, complex algorithms,
  security requirements, and unexpected behavior.

## 8. Constants and Configuration

- Avoid unexplained magic numbers and hardcoded business values.
- Use descriptive constants for meaningful fixed values.
- Keep environment-dependent values in configuration.
- Reuse existing constants and configuration instead of duplicating them.
- Do not extract obvious literals into unnecessary constants.

## 9. Maintainability

- Follow the existing project's architecture and coding conventions.
- Remove unused imports, variables, functions, and unreachable code.
- Remove temporary debug logs and commented-out code.
- Avoid unnecessary dependencies.
- Avoid unrelated refactoring when implementing a specific feature.
- Preserve existing behavior unless explicitly asked to change it.

## 10. Verification Before Finishing

Review every created or modified function:

1. Can another engineer understand its purpose in one pass?
2. Do function and variable names clearly describe their intentions?
3. Does the function have a single, identifiable responsibility?
4. Are invalid inputs and edge cases handled using guard clauses
   wherever appropriate?
5. Is the main execution path easy to follow?
6. Could an existing function or service have been reused?
7. Are errors handled explicitly without being silently swallowed?
8. Are there unnecessary abstractions or complicated expressions?
9. Have unused imports, dead code, and temporary logs been removed?
10. Are comments explaining why rather than what?

Run the applicable formatter, linter, type checker, and tests.
Fix issues introduced by the changes before finishing.

If verification cannot be performed, explicitly report what was
not verified.

# Golden Rule

When choosing between clever code, shorter code, and readable code,
always prefer readable code unless a demonstrated technical
requirement justifies otherwise.
