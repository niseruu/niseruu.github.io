function start() {
  const form = document.querySelector<HTMLFormElement>("[data-coffee-login]");
  if (!form || form.dataset.ready) return;
  form.dataset.ready = "true";
  const message = form.querySelector<HTMLElement>("[role=status]")!;
  const button = form.querySelector("button")!;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    message.textContent = "Checking…";
    try {
      const response = await fetch("/api/coffee/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: new FormData(form).get("passphrase") }),
      });
      if (response.ok) {
        location.assign("/tools/coffee/");
        return;
      }
      const data = await response.json().catch(() => null);
      message.textContent = data?.error ?? "Login failed. Try again.";
    } catch {
      message.textContent = "The server can't be reached. Try again.";
    }
    button.disabled = false;
  });
}

document.addEventListener("astro:page-load", start);
