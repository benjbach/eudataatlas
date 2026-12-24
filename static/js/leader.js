async function cycleQuestions() {
  const heading = document.getElementById("leader");
  const response = await fetch(heading.dataset.content);
  if (!response.ok) return;
  const questions = (await response.json())["leader-questions"];
  if (!questions?.length) return;
  heading.textContent = questions[0];
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // Reserve the tallest question's space even when the heading wraps.
  const current = document.createElement("span");
  heading.replaceChildren(current);
  for (const question of questions) {
    const spacer = document.createElement("span");
    spacer.className = "question-size";
    spacer.textContent = question;
    heading.append(spacer);
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  for (let i = 0; ; i = (i + 1) % questions.length) {
    const question = questions[i];
    heading.setAttribute("aria-label", question);
    for (const character of question) {
      current.textContent += character;
      await wait(65);
    }
    await wait(3000);
    const letters = Array.from(question);
    while (letters.length) {
      letters.pop();
      current.textContent = letters.join("");
      await wait(30);
    }
    await wait(300);
  }
}

cycleQuestions().catch(error => console.warn("Could not load atlas questions", error));
