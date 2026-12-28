#include "paperboy/version.h"

#ifndef PAPERBOY_FW_VERSION
#define PAPERBOY_FW_VERSION "0.0.0"
#endif

namespace paperboy {

const char* version() { return PAPERBOY_FW_VERSION; }

}  // namespace paperboy
