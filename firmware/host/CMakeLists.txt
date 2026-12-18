# Host test project (firmware/SPEC.md, Toolchain): a plain CMake build of the
# IDF-free logic components, run with doctest on macOS and Linux.
#
# One command: ./run-tests.sh (configure, build, ctest; exits non-zero on any
# failing test). This file is not part of the ESP-IDF build.
cmake_minimum_required(VERSION 3.16)

# C is enabled for the one vendored C source (frame's puff.c).
project(paperboy_host_tests LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

enable_testing()

# The firmware version baked into the build; the release pipeline overrides it
# from the git tag (firmware/SPEC.md, Releases).
if(NOT DEFINED PAPERBOY_FW_VERSION)
    set(PAPERBOY_FW_VERSION "0.0.0")
endif()

# IDF-free logic components to build on the host. Each name is a directory under
# firmware/components/ with include/ and src/. Device-only components are left
# off this list; add a component here when it becomes host-testable.
set(PAPERBOY_HOST_COMPONENTS
    frame
    framestore
    logring
    policy
    version
)

set(PAPERBOY_SOURCES "")
set(PAPERBOY_INCLUDES "")
foreach(component IN LISTS PAPERBOY_HOST_COMPONENTS)
    set(component_dir "${CMAKE_CURRENT_SOURCE_DIR}/../components/${component}")
    if(NOT IS_DIRECTORY "${component_dir}")
        message(FATAL_ERROR "host component '${component}' not found at ${component_dir}")
    endif()
    file(GLOB component_sources CONFIGURE_DEPENDS
        "${component_dir}/src/*.c"
        "${component_dir}/src/*.cc"
        "${component_dir}/src/*.cpp"
    )
    list(APPEND PAPERBOY_SOURCES ${component_sources})
    list(APPEND PAPERBOY_INCLUDES "${component_dir}/include")
endforeach()

add_executable(paperboy_host_tests
    ${PAPERBOY_SOURCES}
    test/doctest_main.cpp
    test/frame_test.cpp
    test/framestore_test.cpp
    test/logring_test.cpp
    test/policy_test.cpp
    test/version_test.cpp
)

target_include_directories(paperboy_host_tests PRIVATE
    ${PAPERBOY_INCLUDES}
    "${CMAKE_CURRENT_SOURCE_DIR}/third_party"
)

# The protocol fixtures the frame tests read (protocol/fixtures/README.md),
# located relative to the repo so a checkout builds anywhere.
get_filename_component(PAPERBOY_FIXTURES_DIR
    "${CMAKE_CURRENT_SOURCE_DIR}/../../protocol/fixtures" ABSOLUTE)

target_compile_definitions(paperboy_host_tests PRIVATE
    PAPERBOY_FW_VERSION="${PAPERBOY_FW_VERSION}"
    PAPERBOY_FIXTURES_DIR="${PAPERBOY_FIXTURES_DIR}"
)

add_test(NAME paperboy_host_tests COMMAND paperboy_host_tests)
