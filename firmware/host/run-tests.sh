#!/usr/bin/env bash
# Build and run the host tests (firmware/SPEC.md, Toolchain).
#
#   firmware/host/run-tests.sh
#
# Configures, builds and runs the doctest suite with ctest and exits non-zero if
# any test fails. Extra arguments are passed to the CMake configure step.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
build="${here}/build"

cmake -S "${here}" -B "${build}" "$@"
cmake --build "${build}" --parallel
ctest --test-dir "${build}" --output-on-failure
