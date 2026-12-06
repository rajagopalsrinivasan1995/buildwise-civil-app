import unittest
from unittest.mock import AsyncMock, patch

import httpx

from api import main


class BuildwiseApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        main.app.dependency_overrides[main.get_current_user] = lambda: {"id": "test-user"}
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://testserver",
        )

    async def asyncTearDown(self) -> None:
        await self.client.aclose()
        main.app.dependency_overrides.clear()

    async def test_health_does_not_disclose_configuration(self) -> None:
        response = await self.client.get("/api/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    @patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"})
    async def test_assistant_returns_disclaimer(self) -> None:
        with patch.object(main, "consume_ai_quota", new=AsyncMock(return_value={"allowed": True})):
            with patch.object(main, "generate_content", new=AsyncMock(return_value="Concrete volume = 1 m³.")):
                response = await self.client.post("/api/assistant", json={"question": "How do I calculate volume?"})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["answer"], "Concrete volume = 1 m³.")
        self.assertIn("qualified engineer", response.json()["disclaimer"])

    @patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"})
    async def test_drawing_analyzer_rejects_non_pdf(self) -> None:
        with patch.object(main, "consume_ai_quota", new=AsyncMock(return_value={"allowed": True})):
            response = await self.client.post(
                "/api/drawings/analyze",
                files={"file": ("drawing.pdf", b"not a pdf", "application/pdf")},
            )

        self.assertEqual(response.status_code, 415)

    @patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"})
    async def test_assistant_does_not_call_gemini_when_quota_is_exhausted(self) -> None:
        with patch.object(
            main,
            "consume_ai_quota",
            new=AsyncMock(side_effect=main.HTTPException(status_code=429, detail="limit reached")),
        ):
            with patch.object(main, "generate_content", new=AsyncMock()) as generate:
                response = await self.client.post("/api/assistant", json={"question": "Explain concrete volume."})

        self.assertEqual(response.status_code, 429)
        generate.assert_not_awaited()

    async def test_assistant_requires_a_question(self) -> None:
        response = await self.client.post("/api/assistant", json={"question": "   "})
        self.assertEqual(response.status_code, 422)

    @patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"})
    async def test_drawing_analyzer_returns_text_and_disclaimer(self) -> None:
        with patch.object(main, "consume_ai_quota", new=AsyncMock(return_value={"allowed": True})):
            with patch.object(main, "generate_content", new=AsyncMock(return_value="Page 1: a visible 5 m dimension.")):
                response = await self.client.post(
                    "/api/drawings/analyze",
                    files={"file": ("plan.pdf", b"%PDF-1.7\nexample", "application/pdf")},
                )

        self.assertEqual(response.status_code, 200)
        self.assertIn("5 m", response.json()["analysis"])
        self.assertIn("qualified engineer", response.json()["disclaimer"])

    async def test_ai_endpoint_requires_a_bearer_token(self) -> None:
        main.app.dependency_overrides.clear()
        response = await self.client.post("/api/assistant", json={"question": "How do I estimate concrete volume?"})
        self.assertEqual(response.status_code, 401)


if __name__ == "__main__":
    unittest.main()
