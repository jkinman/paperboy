// The host harness's first test. It exercises the seam the project exists for:
// an IDF-free component (firmware/components/version) compiled into the host
// binary and called from doctest.
#include <doctest/doctest.h>

#include <paperboy/version.h>

#include <string>

TEST_CASE("a pure-logic component is built and linked into the host tests") {
    const std::string version = paperboy::version();
    REQUIRE_FALSE(version.empty());
    CHECK(version.find('.') != std::string::npos);
}
