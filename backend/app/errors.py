"""API errors in the openapi `Error` form (code, message), always with no-cache."""

from fastapi.responses import JSONResponse

UNSUPPORTED_ERRORS = {"extra_forbidden", "literal_error"}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def error_response(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        {"code": code, "message": message},
        status_code=status,
        headers={"Cache-Control": "no-cache"},
    )


def invalid_fields(errors: list[dict]) -> ApiError:
    """The 400 for a request that fails validation (openapi GroundRequest)."""
    if any(err["type"] in UNSUPPORTED_ERRORS for err in errors):
        return ApiError(
            400, "UNSUPPORTED_OPTION", "지원하지 않는 필드나 값이 있습니다."
        )
    return ApiError(400, "INVALID_REQUEST", "요청 형식이 올바르지 않습니다.")
